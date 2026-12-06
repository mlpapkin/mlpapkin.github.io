import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "https://xfqwydkbxuxxsubfeodw.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_aXAKlq7h_s_4HVQACLhm8g_Cha_-sNf";
export const ADMIN_UID = "52b996a8-c9e8-4c6d-a5ac-a224d87665ad";
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function logoURL(path) {
  if (!path) return "";
  return supabase.storage.from("app-logos").getPublicUrl(path).data.publicUrl;
}

export function siteAssetURL(path) {
  if (!path) return "";
  return supabase.storage.from("site-assets").getPublicUrl(path).data.publicUrl;
}

export function apkURL(path, name, version) {
  if (!path) return "#";
  const url = new URL(supabase.storage.from("apks").getPublicUrl(path).data.publicUrl);
  const safeName = String(name || "app").replace(/[\\/:*?"<>|]/g, "-");
  url.searchParams.set("download", safeName + "-" + (version || "1.0") + ".apk");
  return url.toString();
}

export function fileSize(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + " KB";
  return (value / (1024 * 1024)).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1) + " MB";
}

export function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("bn-BD", {
    year: "numeric", month: "short", day: "numeric"
  });
}
