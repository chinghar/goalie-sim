import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';
import { challengeJson, parseChallenge, type Challenge } from '../../src/challenge/challenge';

// Friend challenges: 10 shots from one seed, results carried in the #c= link.
const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const linkFor = (c: Challenge) => `/#c=${b64url(challengeJson(c))}`;
const outcome = (page: Page) => expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });

async function playAllTen(page: Page) {
  for (let i = 1; i <= 10; i++) {
    await outcome(page);
    await page.getByRole('button', { name: /^Next shot/ }).click();
  }
}

test('challenge: start, play 10, copy link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await openMode(page, 'Challenge a friend');
  await expect(page.getByText('Challenge / Shot 1/10')).toBeVisible();
  await expect(page.getByText('Challenge / Shot 1/10 / Junior')).toBeVisible(); // a new player's level
  await playAllTen(page);
  await expect(page.getByTestId('challenge-card')).toContainText('You stopped');
  await expect(page.getByTestId('challenge-card')).toContainText('10 shots at Junior');
  await page.getByLabel('Your name').fill('Sam');
  await page.getByRole('button', { name: 'Copy challenge link' }).click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('#c=');
  const raw = Buffer.from(clip.split('#c=')[1]!, 'base64url').toString('utf8');
  const parsed = parseChallenge(raw);
  expect(typeof parsed).toBe('object');
  if (typeof parsed === 'object') {
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]!.name).toBe('Sam');
    expect(parsed.rows[0]!.r).toHaveLength(10);
  }
});

test('challenge: open a link, intro, compare', async ({ page }) => {
  const url = linkFor({ seed: 42, level: 'pro', difficulty: 'college', rows: [{ name: 'Ann', r: 'SSSSSSSSSS', ms: 300 }] });
  await page.goto(url);
  const card = page.getByTestId('challenge-card');
  await expect(card).toContainText('Ann challenges you: 10 shots at College. Ann stopped 10.');
  await expect(card).toContainText('Played at full speed.');
  expect(new URL(page.url()).hash).toBe('');
  await page.getByRole('button', { name: 'Start' }).click();
  await outcome(page);
  const strip = page.getByTestId('challenge-strip');
  await expect(strip).toBeVisible();
  await expect(strip.getByTestId('strip-row-0')).toHaveText(/Ann.*✓$/);
  await expect(strip.getByTestId('strip-row-0')).not.toHaveText(/✓✓/);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  for (let i = 2; i <= 10; i++) {
    await outcome(page);
    await page.getByRole('button', { name: /^Next shot/ }).click();
  }
  await expect(card.getByTestId('challenge-result')).toHaveText(/^You \d+ – 10 Ann · (You win|You lose|Tie)$/);
  await expect(page.getByRole('button', { name: 'Send it on' })).toBeVisible();
});

test('challenge: a friend on a phone gets a clear invite and can challenge back', async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    (navigator as unknown as { share: (d: ShareData) => Promise<void> }).share = async (d) => { (window as unknown as { __shared: ShareData }).__shared = d; };
  });
  await page.goto(linkFor({ seed: 42, level: 'pro', difficulty: 'college', rows: [{ name: 'Player', r: 'SSSSSSSSSS', ms: 300 }] }));
  const card = page.getByTestId('challenge-card');
  await expect(card).toContainText('A friend challenges you: 10 shots at College. They stopped 10.');
  // Nothing to press but the card, and no shot counted yet.
  await expect(page.getByTestId('touch-controls')).toHaveCount(0);
  await expect(page.getByText('Press Glove / Cover as the shot comes')).toHaveCount(0);
  await expect(page.getByText(/Shot 1\/10/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Start' }).tap();
  await expect(page.getByTestId('touch-stick')).toBeVisible();
  for (let i = 1; i <= 10; i++) {
    await outcome(page);
    await page.getByRole('button', { name: /^Next/ }).tap();
    await expect(page.getByTestId('outcome')).toBeHidden(); // a tap lands a moment later than a click
  }
  await expect(card.getByTestId('challenge-result')).toContainText('10 Friend ·');
  const copy = (await page.getByRole('button', { name: 'Send it on' }).boundingBox())!;
  expect(copy.height).toBeLessThan(70); // one line
  await page.getByRole('button', { name: 'Share challenge' }).tap();
  const shared = await page.evaluate(() => (window as unknown as { __shared: ShareData }).__shared);
  const mine = /^You (\d+)/i.exec((await card.getByTestId('challenge-result').textContent())!)![1];
  expect(shared.text).toBe(`I stopped ${mine} of 10 in Goalie Sim. Can you beat it?`);
  expect(shared.url).toContain('#c=');
  // Ten new shots at the same level, with the usual count first; the player's own level stays Junior.
  await page.getByRole('button', { name: 'Challenge back' }).tap();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('start-count')).toBeVisible();
  await expect(page.getByText('Challenge / Shot 1/10 / College')).toBeVisible();
  await outcome(page);
  await expect(page.getByTestId('challenge-strip')).not.toContainText('Friend');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim')!).state.settings.difficulty)).toBe('junior');
  await context.close();
});

test('challenge: full link', async ({ page }) => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ name: `P${i + 1}`, r: 'SSSSSGGGGG', ms: 300 + i }));
  await page.goto(linkFor({ seed: 7, level: 'pro', difficulty: 'college', rows }));
  await page.getByRole('button', { name: 'Start' }).click();
  await playAllTen(page);
  const card = page.getByTestId('challenge-card');
  await expect(card.getByRole('row', { name: /\(you\)/ })).toHaveCount(1);
  await expect(card.getByRole('row', { name: /\(you\)/ })).not.toContainText('1000 ms'); // no reaction is not a time
  await expect(card).toContainText('This challenge is full (8 players).');
  await expect(page.getByRole('button', { name: 'Send it on' })).toHaveCount(0);
});

test('challenge: damaged link shows a notice', async ({ page }) => {
  await page.goto('/#c=%%%');
  await expect(page.getByText("Couldn't open the challenge: the link is damaged.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
});

test('challenge: runs at full speed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '0.25x' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await openMode(page, 'Challenge a friend');
  await expect(page.getByText('Challenge / Shot 1/10')).toBeVisible();
  await expect(page.getByText('0.25x')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: '0.25x' })).toHaveAttribute('aria-pressed', 'true');
});

test('challenge: leaving ends it', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Challenge a friend');
  await expect(page.getByText('Challenge / Shot 1/10')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Challenge \//)).toHaveCount(0);
  await outcome(page);
  await expect(page.getByTestId('challenge-strip')).toHaveCount(0);
});

test('challenge: Tab does not open the scenario creator', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Challenge a friend');
  for (let i = 1; i <= 3; i++) {
    await outcome(page);
    await page.getByRole('button', { name: /^Next shot/ }).click();
  }
  await expect(page.getByText('Challenge / Shot 4/10')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  await expect(page.getByText('Challenge / Shot 4/10')).toBeVisible();
});

// Review fixes.
test('challenge: N and Esc on intro card are ignored', async ({ page }) => {
  const url = linkFor({ seed: 42, level: 'pro', difficulty: 'college', rows: [{ name: 'Ann', r: 'SSSSSSSSSS', ms: 300 }] });
  await page.goto(url);
  await expect(page.getByTestId('challenge-card')).toBeVisible();
  await page.keyboard.press('n');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('challenge-card')).toBeVisible();
  await expect(page.getByTestId('pause')).toHaveCount(0);
});

test('challenge: Calibrate from pause clears the challenge', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Challenge a friend');
  await expect(page.getByText('Challenge / Shot 1/10')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Calibrate' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Free play\//)).toBeVisible();
  await expect(page.getByText(/Challenge \//)).toHaveCount(0);
});

test('challenge: end card ignores Esc/R and falls back when clipboard is unavailable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  await page.goto('/');
  await openMode(page, 'Challenge a friend');
  await playAllTen(page);
  await expect(page.getByTestId('challenge-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('pause')).toHaveCount(0);
  await expect(page.getByTestId('replay-badge')).toHaveCount(0);
  await page.getByRole('button', { name: 'Copy challenge link' }).click();
  await expect(page.getByText('Copy the link below.')).toBeVisible();
  await expect(page.getByLabel('Challenge link')).toHaveValue(/#c=/);
});
