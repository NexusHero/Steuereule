async function reveal(page, toggle, target) {
  const button = page.getByTestId(toggle)
  await button.or(target).first().waitFor({ state: 'visible', timeout: 20000 })
  if (!(await target.isVisible())) await button.click()
}
export function revealLogin(page) {
  return page.getByTestId('login-passwort-vergessen').waitFor({ state: 'visible', timeout: 20000 })
}

// ADR-0117 keeps the password form visible even when social sign-in and recovery are collapsed.
export async function revealLoginOptions(page) {
  await revealLogin(page)
  const more = page.getByTestId('login-more')
  if (!(await more.isVisible())) return // Browsers without passkeys show providers directly.
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click()
  await more.and(page.getByRole('button', { expanded: true })).waitFor({ state: 'visible' })
}
export async function revealRegistration(page) {
  const button = page.getByText('Passwort + Authenticator-App', { exact: true })
  const password = page.getByTestId('registrierung-passwort')
  await button.or(password).first().waitFor({ state: 'visible' })
  if (!(await password.isVisible())) await button.click()
}
export function revealTopics(page, target) {
  return reveal(page, 'cockpit-topics', target)
}
