/**
 * Contact section enhancements (M6). Everything here is progressive: without
 * JS the email link works, the copy button stays hidden, and the form (when
 * rendered) is a plain HTML POST to Formspree with native validation.
 *
 * Formspree protocol (from the official @formspree/core client):
 *   POST https://formspree.io/f/{id}, body FormData, header Accept: application/json
 *   success → { next: string }
 *   failure → { errors: [{ field?, code?, message }] } or { error: string }
 */

type Field = HTMLInputElement | HTMLTextAreaElement;
type ServerError = { field?: string; code?: string; message?: string };

const FIELD_NAMES = ['name', 'email', 'message'] as const;
type FieldName = (typeof FIELD_NAMES)[number];

const MESSAGES: Record<FieldName, { empty: string; invalid?: string; long: string }> = {
  name: { empty: 'Enter your name.', long: 'Keep your name under 100 characters.' },
  email: {
    empty: 'Enter your email address.',
    invalid: 'Enter a valid email address, like name@example.com.',
    long: 'Enter a shorter email address.',
  },
  message: { empty: 'Enter a message.', long: 'Keep your message under 5,000 characters.' },
};

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIMEOUT_MS = 15000;

// ---- Copy email ------------------------------------------------------------
function initCopy() {
  const button = document.querySelector<HTMLButtonElement>('[data-copy-email]');
  const status = document.querySelector<HTMLElement>('[data-copy-status]');
  const address = button?.dataset.copyEmail;
  if (!button || !status || !address || !navigator.clipboard || !window.isSecureContext) return;

  let clearTimer = 0;
  const announce = (text: string) => {
    clearTimeout(clearTimer);
    status.textContent = '';
    // Re-set on the next frame so repeated identical messages are re-announced.
    requestAnimationFrame(() => {
      status.textContent = text;
    });
    clearTimer = window.setTimeout(() => (status.textContent = ''), 4000);
  };

  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(address);
      announce('Email address copied');
    } catch {
      announce('Couldn’t copy — select the address to copy it');
    }
  });
}

// ---- Form --------------------------------------------------------------------
function initForm() {
  const form = document.querySelector<HTMLFormElement>('[data-contact-form]');
  if (!form) return;
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]');
  if (!status || !submit) return;
  const email = status.dataset.email ?? '';
  const submitLabel = submit.textContent?.trim() || 'Send message';

  const fields = FIELD_NAMES.map((n) => form.elements.namedItem(n)).filter(
    (f): f is Field => f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement,
  );
  if (fields.length !== FIELD_NAMES.length) return;

  // JS takes over validation so errors are inline and announced consistently.
  form.noValidate = true;

  const errorEl = (field: Field) =>
    form.querySelector<HTMLElement>(`[data-error-for="${field.name}"]`);

  const check = (field: Field): string | null => {
    const m = MESSAGES[field.name as FieldName];
    const value = field.value.trim();
    if (!value) return m.empty;
    if (field.maxLength > 0 && field.value.length > field.maxLength) return m.long;
    if (field.name === 'email' && (field.validity.typeMismatch || !EMAIL_SHAPE.test(value)))
      return m.invalid ?? m.empty;
    return null;
  };

  const showError = (field: Field, message: string) => {
    const el = errorEl(field);
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', el.id);
  };

  const clearError = (field: Field) => {
    const el = errorEl(field);
    if (el) {
      el.textContent = '';
      el.hidden = true;
    }
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  };

  const setStatus = (tone: 'info' | 'success' | 'error', ...parts: (string | Node)[]) => {
    status.dataset.tone = tone;
    status.replaceChildren(...parts);
  };

  const emailFallback = () => {
    const a = document.createElement('a');
    a.href = `mailto:${email}`;
    a.textContent = email;
    return a;
  };

  // After a first attempt, re-check fields as the visitor corrects them.
  let attempted = false;
  for (const field of fields) {
    field.addEventListener('input', () => {
      if (!attempted) return;
      const message = check(field);
      if (message) showError(field, message);
      else clearError(field);
    });
  }

  let sending = false;
  const setSending = (on: boolean) => {
    sending = on;
    form.setAttribute('aria-busy', String(on));
    // aria-disabled (not disabled) keeps focus on the button while sending.
    submit.setAttribute('aria-disabled', String(on));
    submit.textContent = on ? 'Sending…' : submitLabel;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return; // duplicate submission guard

    attempted = true;
    let firstInvalid: Field | null = null;
    for (const field of fields) {
      const message = check(field);
      if (message) {
        showError(field, message);
        firstInvalid ??= field;
      } else {
        clearError(field);
      }
    }
    if (firstInvalid) {
      status.replaceChildren();
      firstInvalid.focus();
      return;
    }

    setSending(true);
    setStatus('info', 'Sending your message…');

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      let body: { next?: unknown; errors?: ServerError[]; error?: string } | null = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      const serverErrors = Array.isArray(body?.errors) ? body.errors : [];
      if (response.ok && serverErrors.length === 0 && !body?.error) {
        form.reset();
        fields.forEach(clearError);
        attempted = false;
        setStatus('success', 'Thank you — your message has been sent.');
        status.focus();
        return;
      }

      // Field-level problems reported by Formspree: show them inline.
      const fieldErrors = serverErrors.filter((e) => FIELD_NAMES.includes(e.field as FieldName));
      if (fieldErrors.length > 0) {
        let first: Field | null = null;
        for (const e of fieldErrors) {
          const field = fields.find((f) => f.name === e.field)!;
          const m = MESSAGES[field.name as FieldName];
          showError(field, e.code === 'TYPE_EMAIL' && m.invalid ? m.invalid : e.message || m.empty);
          first ??= field;
        }
        setStatus('error', 'Please check the highlighted fields and try again.');
        first?.focus();
        return;
      }
      throw new Error(body?.error || serverErrors[0]?.message || `HTTP ${response.status}`);
    } catch {
      // Keep everything the visitor typed; offer the direct route.
      setStatus(
        'error',
        'Sorry, your message couldn’t be sent. Your text is still in the form — please try again, or email me directly at ',
        emailFallback(),
        '.',
      );
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  });
}

initCopy();
initForm();
