import { expect, test, type Browser, type Page } from '@playwright/test';

function uniqueEmail(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`;
}

async function signupOwner(page: Page, name: string, email: string, password: string) {
  await page.goto('/signup');
  await page.getByLabel(/full name/i).fill(name);
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole('button', { name: /create account/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function createPoll(
  page: Page,
  opts: { question: string; options: string[]; hideResults?: boolean; draft?: boolean },
): Promise<string> {
  await page.goto('/polls/new');
  await page.getByLabel(/question/i).fill(opts.question);
  for (let i = 0; i < opts.options.length; i++) {
    if (i >= 2) {
      await page.getByRole('button', { name: /add option/i }).click();
    }
    await page.getByRole('textbox', { name: `Option ${i + 1}`, exact: true }).fill(opts.options[i]);
  }
  if (opts.hideResults) {
    await page.getByRole('button', { name: /visible before voting/i }).click();
  }
  if (opts.draft) {
    await page.getByRole('button', { name: /save as draft/i }).click();
  }
  await page.getByRole('button', { name: /create poll/i }).click();
  await expect(page).toHaveURL(/\/polls\/[a-f0-9]{24}$/);
  const pollUrl = page.url();
  const match = pollUrl.match(/\/polls\/([a-f0-9]{24})$/);
  if (!match) throw new Error(`Could not extract poll ID from ${pollUrl}`);
  return match[1];
}

async function closeShareModalIfOpen(page: Page) {
  const closeBtn = page.getByRole('button', { name: /close share dialog/i });
  if (await closeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await closeBtn.click();
  }
}

test.describe('PulsePoll E2E suite', () => {
  test('landing page loads cleanly with zero console/asset errors, theme toggle, demo & 404', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedAssets: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // /api/auth/me intentionally returns 401 for logged-out visitors
        if (!text.includes('401')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() >= 400 && !url.includes('/api/auth/me')) {
        failedAssets.push(`${res.status()} ${url}`);
      }
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/local demo/i)).toBeVisible();

    // Local demo allows one simulated vote then reset
    const goBtn = page.getByRole('button', { name: /go \+ gin api/i });
    await goBtn.click();
    await expect(goBtn).toBeDisabled();
    await page.getByRole('button', { name: /reset preview/i }).click();
    await expect(goBtn).toBeEnabled();

    // Dark/light mode toggle persists class on <html>
    const themeToggle = page.getByRole('button', { name: /switch to dark mode/i });
    await themeToggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: /switch to light mode/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // Check mobile viewport overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Unknown route renders app 404
    await page.goto('/this-route-does-not-exist');
    await expect(page.getByRole('heading', { name: /page not found/i })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(failedAssets).toEqual([]);
  });

  test('auth guards redirect unauthenticated visitors from protected routes', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/polls/new');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('full live flow across two independent browser contexts (vote, live SSE, dup guard, close, delete)', async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    const ownerCtx = await browser.newContext();
    const voterCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    const voterPage = await voterCtx.newPage();

    const email = uniqueEmail('e2e_owner');
    const question = `E2E Live Poll ${Date.now()}`;
    let pollId = '';

    try {
      await signupOwner(ownerPage, 'E2E Owner', email, 'password-12345');
      pollId = await createPoll(ownerPage, {
        question,
        options: ['Server-Sent Events', 'WebSockets', 'Long Polling'],
      });

      // Anonymous visitors are prompted to log in instead of voting
      const anonCtx = await browser.newContext();
      const anonPage = await anonCtx.newPage();
      await anonPage.goto(`/polls/${pollId}`);
      await expect(anonPage.getByRole('heading', { name: /log in to vote/i })).toBeVisible();
      await expect(anonPage.getByRole('button', { name: /submit vote/i })).toHaveCount(0);
      await anonCtx.close();

      // Voter signs in with a free account before voting
      await signupOwner(voterPage, 'E2E Voter', uniqueEmail('e2e_voter'), 'password-12345');
      await closeShareModalIfOpen(ownerPage);

      // Share modal opens automatically with QR code SVG
      await expect(ownerPage.getByRole('dialog')).toBeVisible();
      await expect(ownerPage.locator('[role="dialog"] svg').first()).toBeVisible();
      await closeShareModalIfOpen(ownerPage);

      // Owner stream shows Live
      await expect(ownerPage.getByText('Live', { exact: true }).first()).toBeVisible();

      // Voter joins via landing page quick-join input!
      await voterPage.goto('/');
      await voterPage.getByLabel(/already have a poll link/i).fill(pollId);
      await voterPage.getByRole('button', { name: /join poll/i }).click();
      await expect(voterPage).toHaveURL(new RegExp(`/polls/${pollId}$`));
      await expect(voterPage.getByText(question)).toBeVisible();
      await expect(voterPage.getByText('Live', { exact: true }).first()).toBeVisible();

      // Voter casts a vote
      await voterPage.getByRole('radio', { name: 'Server-Sent Events' }).check();
      await voterPage.getByRole('button', { name: /submit vote/i }).click();
      await expect(voterPage.getByText(/your vote is in/i)).toBeVisible();

      // Owner page updates LIVE with NO reload!
      await expect(ownerPage.getByText('1 vote').first()).toBeVisible({ timeout: 8000 });
      await expect(ownerPage.getByText('100%').first()).toBeVisible({ timeout: 8000 });

      // Duplicate vote guard persists across reload on Voter
      await voterPage.reload();
      await expect(voterPage.getByRole('button', { name: /submit vote/i })).toHaveCount(0);
      await expect(voterPage.getByText(/your vote/i).first()).toBeVisible();

      // Pause & resume live button works
      await voterPage.getByRole('button', { name: /pause live/i }).click();
      await expect(voterPage.getByText('Paused', { exact: true })).toBeVisible();
      await voterPage.getByRole('button', { name: /resume live/i }).click();
      await expect(voterPage.getByText('Live', { exact: true }).first()).toBeVisible();

      // Owner closes poll -> Voter sees closed state LIVE without reload!
      await ownerPage.getByRole('button', { name: /^close$/i }).click();
      await expect(ownerPage.getByText('Closed', { exact: true }).first()).toBeVisible();
      await expect(
        voterPage.getByText(/this poll is closed and no longer accepting votes/i),
      ).toBeVisible({ timeout: 8000 });

      // Owner edits poll -> options are locked after first vote
      await ownerPage.getByRole('link', { name: /^edit$/i }).click();
      await expect(ownerPage.getByText(/locked after first vote/i)).toBeVisible();
      await expect(ownerPage.getByRole('textbox', { name: 'Option 1', exact: true })).toBeDisabled();
      await ownerPage.getByRole('link', { name: /back to poll/i }).click();

      // Owner deletes poll -> Voter sees live removal banner without reload!
      await ownerPage.getByRole('button', { name: /delete poll/i }).click();
      await ownerPage.getByRole('alertdialog').getByRole('button', { name: /delete poll/i }).click();
      await expect(ownerPage).toHaveURL(/\/dashboard$/);
      await expect(voterPage.getByText(/this poll was removed/i)).toBeVisible({ timeout: 8000 });
      pollId = '';
    } finally {
      if (pollId) {
        await ownerPage.request.delete(`/api/polls/${pollId}`).catch(() => undefined);
      }
      await ownerCtx.close();
      await voterCtx.close();
    }
  });

  test('privacy-hidden poll hides results until voter submits, then reveals breakdown', async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    const ownerCtx = await browser.newContext();
    const voterCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    const voterPage = await voterCtx.newPage();

    const email = uniqueEmail('e2e_privacy');
    let pollId = '';

    try {
      await signupOwner(ownerPage, 'Privacy Owner', email, 'password-12345');
      pollId = await createPoll(ownerPage, {
        question: `Hidden Results Poll ${Date.now()}`,
        options: ['Alpha', 'Beta'],
        hideResults: true,
      });
      await closeShareModalIfOpen(ownerPage);

      // Voter needs an account to vote
      await signupOwner(voterPage, 'Privacy Voter', uniqueEmail('e2e_privacy_voter'), 'password-12345');

      // Owner can still see results
      await expect(ownerPage.getByRole('list', { name: /poll results/i })).toBeVisible();

      // Unvoted visitor sees hidden-results message and NO percentages
      await voterPage.goto(`/polls/${pollId}`);
      await expect(voterPage.getByText(/results unlock after you vote/i)).toBeVisible();
      await expect(voterPage.getByRole('list', { name: /poll results/i })).toHaveCount(0);

      // Casting vote unlocks breakdown immediately
      await voterPage.getByRole('radio', { name: 'Beta' }).check();
      await voterPage.getByRole('button', { name: /submit vote/i }).click();
      await expect(voterPage.getByRole('list', { name: /poll results/i })).toBeVisible();
      await expect(voterPage.getByText('100%').first()).toBeVisible();

      // Clean up poll
      await ownerPage.request.delete(`/api/polls/${pollId}`);
      pollId = '';
    } finally {
      if (pollId) {
        await ownerPage.request.delete(`/api/polls/${pollId}`).catch(() => undefined);
      }
      await ownerCtx.close();
      await voterCtx.close();
    }
  });

  test('API duplicate-vote and authorization checks hold directly against live stack', async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    const ownerCtx = await browser.newContext();
    const strangerCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    const strangerPage = await strangerCtx.newPage();
    let pollId = '';

    try {
      await signupOwner(ownerPage, 'API Owner', uniqueEmail('e2e_api'), 'password-12345');
      pollId = await createPoll(ownerPage, {
        question: `API Guard Poll ${Date.now()}`,
        options: ['Yes', 'No'],
      });

      // Unauthenticated caller cannot close or delete or vote
      const unauthClose = await strangerPage.request.post(`/api/polls/${pollId}/close`);
      expect(unauthClose.status()).toBe(401);
      const unauthVote = await strangerPage.request.post(`/api/polls/${pollId}/vote`, {
        data: { option_id: 'opt_1' },
      });
      expect(unauthVote.status()).toBe(401);

      // Signed-up stranger gets 200 on first vote, 409 on second vote
      await signupOwner(strangerPage, 'API Stranger', uniqueEmail('e2e_stranger'), 'password-12345');
      const vote1 = await strangerPage.request.post(`/api/polls/${pollId}/vote`, {
        data: { option_id: 'opt_1' },
      });
      expect(vote1.status()).toBe(200);

      const vote2 = await strangerPage.request.post(`/api/polls/${pollId}/vote`, {
        data: { option_id: 'opt_2' },
      });
      expect(vote2.status()).toBe(409);

      // Invalid option rejected with 400
      const badVote = await ownerPage.request.post(`/api/polls/${pollId}/vote`, {
        data: { option_id: 'opt_999' },
      });
      expect(badVote.status()).toBe(400);

      // Health check returns ok for mongo and redis
      const health = await strangerPage.request.get('/api/health');
      expect(health.status()).toBe(200);
      const body = await health.json();
      expect(body.mongo).toBe('ok');
      expect(body.redis).toBe('ok');

      await ownerPage.request.delete(`/api/polls/${pollId}`);
      pollId = '';
    } finally {
      if (pollId) {
        await ownerPage.request.delete(`/api/polls/${pollId}`).catch(() => undefined);
      }
      await ownerCtx.close();
      await strangerCtx.close();
    }
  });
});
