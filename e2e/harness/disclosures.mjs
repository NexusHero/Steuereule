// Both controls are conditional: password-only browsers and populated years already show the target.
async function reveal(page, toggle, target) {
  const button = page.getByTestId(toggle)
  await button.or(target).first().waitFor({ state: 'visible', timeout: 20000 })
  if (!(await target.isVisible())) await button.click()
}
export function revealLogin(page) {
  return reveal(page, 'login-more', page.getByTestId('login-passwort-vergessen'))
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
