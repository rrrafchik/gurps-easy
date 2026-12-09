export function bindEvents(rootElement, onAction, onFieldChange = () => {}) {
  if (!rootElement || typeof onAction !== 'function') return;

  rootElement.addEventListener('click', (event) => {
    const actionElement = event.target.closest('button[data-action], a[data-action]');
    if (!actionElement || !rootElement.contains(actionElement)) return;

    if (actionElement.dataset.action === 'toggle-password') {
      const input = actionElement.closest('.password-field')?.querySelector('input');
      if (!input) return;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      actionElement.textContent = visible ? 'Скрыть' : 'Показать';
      actionElement.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
      actionElement.setAttribute('aria-pressed', String(visible));
      input.focus();
      return;
    }

    onAction(actionElement.dataset.action, {
      campaignId: actionElement.dataset.campaignId,
      invitationId: actionElement.dataset.invitationId
    });
  });

  rootElement.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-action]');
    if (!form || !rootElement.contains(form)) return;
    event.preventDefault();
    onAction(form.dataset.action, { form });
  });

  rootElement.addEventListener('input', (event) => {
    const field = event.target.closest('[data-auth-field]');
    if (field && rootElement.contains(field)) {
      onFieldChange(field.dataset.authField, field.value);
      return;
    }
    const campaignField = event.target.closest('[data-campaign-field]');
    if (campaignField && rootElement.contains(campaignField)) {
      onFieldChange(campaignField.dataset.campaignField, campaignField.value);
      return;
    }
    const activationField = event.target.closest('[data-activation-field]');
    if (activationField && rootElement.contains(activationField)) {
      onFieldChange(`activation-${activationField.dataset.activationField}`, activationField.value);
      return;
    }
    const invitationField = event.target.closest('[data-invitation-field]');
    if (invitationField && rootElement.contains(invitationField)) {
      onFieldChange(`invitation-${invitationField.dataset.invitationField}`, invitationField.value);
      return;
    }
    const joinField = event.target.closest('[data-join-field]');
    if (joinField && rootElement.contains(joinField)) {
      onFieldChange(`join-${joinField.dataset.joinField}`, joinField.value);
    }
  });
}
