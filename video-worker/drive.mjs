// Uploads to Google Drive with the teacher's own access token (passed by NeXTScript per job), so
// files land in their course folder exactly like the guide and quiz. Re-making a video writes new
// content into the same file, so a link already shared with students keeps working.
import { readFileSync } from "node:fs";

// DRIVE_API_BASE is only for testing against a fake Drive.
const API = process.env.DRIVE_API_BASE ?? "https://www.googleapis.com";

async function check(res, what) {
  if (res.ok) return res;
  const body = await res.text().catch(() => "");
  const err = new Error(`${what} failed (${res.status}): ${body.slice(0, 300)}`);
  err.status = res.status;
  throw err;
}

/**
 * Creates (or, with existingId, replaces the content of) a Drive file with a resumable upload.
 * A replaced file that no longer exists or can't be opened is created fresh instead.
 */
export async function uploadFile({ accessToken, filePath, name, mimeType, folderId, existingId }) {
  const bytes = readFileSync(filePath);
  const auth = { Authorization: `Bearer ${accessToken}` };
  const start = async (id) => {
    const url = id
      ? `${API}/upload/drive/v3/files/${id}?uploadType=resumable&supportsAllDrives=true&fields=id`
      : `${API}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id`;
    const meta = id ? { name } : { name, mimeType, ...(folderId ? { parents: [folderId] } : {}) };
    return fetch(url, {
      method: id ? "PATCH" : "POST",
      headers: { ...auth, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mimeType, "X-Upload-Content-Length": String(bytes.length) },
      body: JSON.stringify(meta),
    });
  };
  let res = await start(existingId);
  if (existingId && (res.status === 404 || res.status === 403)) res = await start(undefined);
  await check(res, "Starting the Drive upload");
  const location = res.headers.get("location");
  const put = await check(await fetch(location, { method: "PUT", headers: { "Content-Type": mimeType }, body: bytes }), "Uploading to Drive");
  const { id } = await put.json();
  return { id, replaced: !!existingId && id === existingId };
}
