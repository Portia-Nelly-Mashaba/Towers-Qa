import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';

type TowerJson = { id: number; name: string; height_m: unknown; status: string };

const isTowersCall = (method: string) => (r: Request | Response) => {
  const req = 'request' in r ? r.request() : r;
  return new URL(req.url()).pathname === '/api/towers' && req.method() === method;
};
const isListResponse = isTowersCall('GET');
const isCreateResponse = isTowersCall('POST');

/**
 * The towers page. Every action waits for the API call it triggers and for the table to be
 * redrawn from that response, so tests never read the page halfway through an update.
 */
export class TowersPage {
  readonly rows: Locator;
  readonly message: Locator;
  private readonly nameInput: Locator;
  private readonly heightInput: Locator;
  private readonly statusSelect: Locator;
  private readonly createButton: Locator;

  constructor(private readonly page: Page) {
    this.rows = page.locator('#grid tbody tr');
    this.message = page.locator('#msg');
    this.nameInput = page.getByLabel('Name');
    this.heightInput = page.getByLabel('Height');
    this.statusSelect = page.getByLabel('Status');
    this.createButton = page.getByRole('button', { name: 'Create' });
  }

  async open(): Promise<void> {
    const [list] = await Promise.all([this.page.waitForResponse(isListResponse), this.page.goto('/')]);
    await this.waitForTable(list);
  }

  async refresh(): Promise<void> {
    await this.waitForTable(await this.clickRefresh());
  }

  /** Clicks Refresh and returns the list response without assuming the table can be redrawn from it. */
  async clickRefresh(): Promise<Response> {
    const [list] = await Promise.all([
      this.page.waitForResponse(isListResponse),
      this.page.getByRole('button', { name: 'Refresh' }).click(),
    ]);
    return list;
  }

  /** Clicks "Show Active Only" and returns the URL the page requested. */
  async showActiveOnly(): Promise<URL> {
    const [list] = await Promise.all([
      this.page.waitForResponse(isListResponse),
      this.page.getByRole('button', { name: 'Show Active Only' }).click(),
    ]);
    await this.waitForTable(list);
    return new URL(list.url());
  }

  /** Sorting happens in the browser without an API call, so there is nothing to wait for. */
  async sortByHeight(): Promise<void> {
    await this.page.getByRole('button', { name: 'Sort by Height (desc)' }).click();
  }

  async fillForm(tower: { name: string; height: string; status?: 'active' | 'inactive' }): Promise<void> {
    await this.nameInput.fill(tower.name);
    await this.heightInput.fill(tower.height);
    if (tower.status) await this.statusSelect.selectOption(tower.status);
  }

  /** Fills the form, clicks Create, waits for the create call and the list reload that follows. */
  async addTower(tower: { name: string; height: string; status?: 'active' | 'inactive' }) {
    await this.fillForm(tower);
    const [created, list] = await Promise.all([
      this.page.waitForResponse(isCreateResponse),
      this.page.waitForResponse(isListResponse),
      this.createButton.click(),
    ]);
    await this.waitForTable(list);
    return { status: created.status(), body: await created.json() };
  }

  /**
   * Clicks Create and reports whether a create request left the browser within one second.
   * Used to check that the form blocks invalid input. Only the passing case, where nothing is
   * sent, waits for the full second.
   */
  async submitAndReportIfSent(): Promise<boolean> {
    const sent = this.page
      .waitForRequest(isTowersCall('POST'), { timeout: 1_000 })
      .then(() => true, () => false);
    await this.createButton.click();
    return sent;
  }

  nameCell(row: Locator): Locator {
    return row.locator('td').nth(1);
  }

  names(): Promise<string[]> {
    return this.column(2);
  }

  heights(): Promise<string[]> {
    return this.column(3);
  }

  statuses(): Promise<string[]> {
    return this.column(4);
  }

  private column(n: number): Promise<string[]> {
    return this.page.locator(`#grid tbody td:nth-child(${n})`).allTextContents();
  }

  private async waitForTable(list: Response): Promise<void> {
    const towers = (await list.json()) as TowerJson[];
    await expect(this.rows).toHaveCount(towers.length);
  }
}
