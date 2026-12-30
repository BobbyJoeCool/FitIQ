import { expect, test } from '@playwright/test'
import { DEMO_LOGIN } from '../../src/features/auth/demo'
import { mockCatalog } from './support'

/** The one-tap demo (#95): both ways in, and signing out without ending others' visits. */

test('the sign-in screen opens the demo with one tap', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Try the demo' }).click()
  await expect(page.getByRole('heading', { name: /^Hi, / })).toBeVisible()
})

test('/demo opens it from a link, and one visitor signing out leaves others in', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await (await browser.newContext({ baseURL })).newPage()
  for (const visitor of [page, other]) {
    await mockCatalog(visitor)
    await visitor.goto('/demo')
    await expect(visitor.getByRole('heading', { name: /^Hi, / })).toBeVisible()
  }

  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${DEMO_LOGIN.email}.`)).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible()

  // Pretend the other visitor's access token has run out, so the app has to renew
  // it on reload. That's what fails if the server ended their session.
  await other.evaluate(async () => {
    const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))!
    const session = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }))
  })
  await other.reload()
  await expect(other.getByRole('heading', { name: /^Hi, / })).toBeVisible()
  await other.context().close()
})
