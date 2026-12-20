// The Drive side of duplicating a course (lib/courseCopy.ts): copies the course folder, every lesson
// folder and every other Drive file the course's records link to, and returns old id -> new id.

import { google, type drive_v3 } from "googleapis";
import { publishForm } from "@/lib/google";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const FORM_MIME = "application/vnd.google-apps.form";
const CONCURRENCY = 6;

function driveFor(accessToken: string): drive_v3.Drive {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth });
}

/** Runs fn over items, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

export interface DriveCopyResult {
  /** Old Drive id -> its copy's id. */
  ids: Map<string, string>;
  /** Linked files that couldn't be copied (no access, deleted). Their links still point at the original. */
  failed: string[];
}

export class CourseDriveCopier {
  private drive: drive_v3.Drive;
  readonly ids = new Map<string, string>();
  readonly failed = new Set<string>();

  constructor(private accessToken: string) {
    this.drive = driveFor(accessToken);
  }

  async createFolder(name: string, parentId?: string): Promise<{ id: string; url: string }> {
    const res = await this.drive.files.create({
      requestBody: { name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) },
      fields: "id, webViewLink",
      supportsAllDrives: true,
    });
    return { id: res.data.id!, url: res.data.webViewLink! };
  }

  private async copyFile(file: drive_v3.Schema$File, parentId: string): Promise<void> {
    if (this.ids.has(file.id!)) return;
    try {
      const res = await this.drive.files.copy({
        fileId: file.id!,
        requestBody: { name: file.name ?? undefined, parents: [parentId] },
        fields: "id",
        supportsAllDrives: true,
      });
      this.ids.set(file.id!, res.data.id!);
      // A copied Form may start unpublished; students couldn't submit it.
      if (file.mimeType === FORM_MIME) await publishForm(res.data.id!, this.accessToken).catch(() => {});
    } catch {
      this.failed.add(file.id!);
    }
  }

  private async children(folderId: string): Promise<drive_v3.Schema$File[]> {
    const out: drive_v3.Schema$File[] = [];
    let pageToken: string | undefined;
    do {
      const res = await this.drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, mimeType)",
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      out.push(...(res.data.files ?? []));
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
    return out;
  }

  /** Copies everything inside srcFolderId into destFolderId, sub-folders included. */
  async copyContents(srcFolderId: string, destFolderId: string): Promise<void> {
    this.ids.set(srcFolderId, destFolderId);
    let items: drive_v3.Schema$File[];
    try {
      items = await this.children(srcFolderId);
    } catch {
      this.failed.add(srcFolderId);
      return;
    }
    const folders = items.filter(f => f.mimeType === FOLDER_MIME);
    const files = items.filter(f => f.mimeType !== FOLDER_MIME);
    await eachLimited(files, CONCURRENCY, f => this.copyFile(f, destFolderId));
    for (const f of folders) {
      if (this.ids.has(f.id!)) continue;
      const dest = await this.createFolder(f.name ?? "Folder", destFolderId);
      await this.copyContents(f.id!, dest.id);
    }
  }

  /**
   * Copies each linked id that hasn't been copied yet into the folder `parentFor` names: a folder with
   * its contents, a file on its own. Ids this account can't open are recorded in `failed`.
   */
  async copyLinked(ids: string[], parentFor: (id: string) => string): Promise<void> {
    const todo = [...new Set(ids)].filter(id => !this.ids.has(id) && !this.failed.has(id));
    const metas: drive_v3.Schema$File[] = [];
    await eachLimited(todo, CONCURRENCY, async id => {
      try {
        const res = await this.drive.files.get({ fileId: id, fields: "id, name, mimeType, trashed", supportsAllDrives: true });
        if (res.data.trashed) this.failed.add(id);
        else metas.push(res.data);
      } catch {
        this.failed.add(id);
      }
    });
    // Folders first, so a file linked on its own that sits in one of them is copied with it.
    for (const f of metas.filter(m => m.mimeType === FOLDER_MIME)) {
      if (this.ids.has(f.id!)) continue;
      const dest = await this.createFolder(f.name ?? "Folder", parentFor(f.id!));
      await this.copyContents(f.id!, dest.id);
    }
    const files = metas.filter(m => m.mimeType !== FOLDER_MIME && !this.ids.has(m.id!));
    await eachLimited(files, CONCURRENCY, f => this.copyFile(f, parentFor(f.id!)));
  }

  result(): DriveCopyResult {
    return { ids: this.ids, failed: [...this.failed] };
  }
}
