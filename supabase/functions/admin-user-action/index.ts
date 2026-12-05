import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_UID = "52b996a8-c9e8-4c6d-a5ac-a224d87665ad";
const SITE_ORIGIN = "https://mlpapkin.github.io";

const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const origin = request.headers.get("origin");
  if (origin && origin !== SITE_ORIGIN) return json({ error: "Origin not allowed." }, 403);

  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "");
  if (!accessToken) return json({ error: "Sign in as the administrator first." }, 401);

  try {
    const viewer = createClient(PROJECT_URL, PUBLIC_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await viewer.auth.getUser(accessToken);
    if (authError || !user || user.id !== ADMIN_UID) {
      return json({ error: "Only the site owner can perform this action." }, 403);
    }

    const admin = createClient(PROJECT_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await request.json();
    const action = String(body.action || "");
    const targetId = String(body.user_id || "");
    if (!targetId || targetId === ADMIN_UID) {
      return json({ error: "A customer account is required." }, 400);
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id,email,display_name,phone,account_status,plan_status,monthly_upload_limit,paid_until")
      .eq("id", targetId)
      .maybeSingle();
    if (profileError || !profile) return json({ error: "Customer account was not found." }, 404);

    if (action === "set_customer_password") {
      const password = body.password;
      if (typeof password !== "string" || !/^[A-Za-z0-9]{6,64}$/.test(password)) {
        return json({ error: "পাসওয়ার্ডে ৬ থেকে ৬৪টি ইংরেজি অক্ষর বা সংখ্যা দিন।" }, 400);
      }
      const { error } = await admin.auth.admin.updateUserById(targetId, { password });
      if (error) return json({ error: "পাসওয়ার্ড বদলানো যায়নি: " + error.message }, 400);
      await admin.from("admin_audit_log").insert({
        actor_id: user.id,
        subject_user_id: targetId,
        event: "customer.password_set",
        details: { method: "admin_set" },
      });
      return json({ ok: true, message: "গ্রাহকের পাসওয়ার্ড বদলানো হয়েছে।" });
    }

    if (action === "update_customer") {
      const displayName = String(body.display_name ?? profile.display_name).trim();
      const phone = String(body.phone ?? profile.phone ?? "").trim();
      const email = String(body.email ?? profile.email).trim().toLowerCase();
      const planStatus = body.plan_status === "paid" ? "paid" : "free";
      const accountStatus = body.account_status === "suspended" ? "suspended" : "active";
      const uploadLimit = Number(body.monthly_upload_limit ?? profile.monthly_upload_limit);
      const paidUntil = body.paid_until ? new Date(body.paid_until) : null;

      if (!displayName || displayName.length > 50) {
        return json({ error: "নাম ১ থেকে ৫০ অক্ষরের মধ্যে দিন।" }, 400);
      }
      if (email !== profile.email && !validEmail(email)) {
        return json({ error: "সঠিক ইমেইল ঠিকানা দিন।" }, 400);
      }
      if (phone.length > 24) return json({ error: "ফোন নম্বরটি খুব বড়।" }, 400);
      if (!Number.isInteger(uploadLimit) || uploadLimit < 0 || uploadLimit > 100) {
        return json({ error: "মাসিক আপলোড সীমা ০ থেকে ১০০-এর মধ্যে দিন।" }, 400);
      }
      if (planStatus === "paid" && (!paidUntil || Number.isNaN(paidUntil.getTime()) || paidUntil <= new Date())) {
        return json({ error: "পেইড মেয়াদ শেষের একটি ভবিষ্যৎ তারিখ দিন।" }, 400);
      }

      const { data: authData, error: userError } = await admin.auth.admin.getUserById(targetId);
      if (userError || !authData.user) return json({ error: "Auth account was not found." }, 404);
      const metadata = { ...(authData.user.user_metadata || {}), display_name: displayName };
      if (email !== profile.email) {
        const { error } = await admin.auth.admin.updateUserById(targetId, {
          email,
          user_metadata: metadata,
        });
        if (error) return json({ error: "ইমেইল বদলানো যায়নি: " + error.message }, 400);
      } else {
        const { error } = await admin.auth.admin.updateUserById(targetId, {
          user_metadata: metadata,
        });
        if (error) return json({ error: "নাম বদলানো যায়নি: " + error.message }, 400);
      }

      const update = await admin.from("profiles").update({
        email,
        display_name: displayName,
        phone: phone || null,
        account_status: accountStatus,
        plan_status: planStatus,
        monthly_upload_limit: uploadLimit,
        paid_until: planStatus === "paid" ? paidUntil!.toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq("id", targetId);
      if (update.error) return json({ error: "অ্যাকাউন্ট তথ্য সংরক্ষণ হয়নি: " + update.error.message }, 500);

      const { error: banError } = await admin.auth.admin.updateUserById(targetId, {
        ban_duration: accountStatus === "suspended" ? "876000h" : "none",
      });
      if (banError) return json({ error: "অ্যাকাউন্টের সাইন-ইন অবস্থা বদলানো যায়নি: " + banError.message }, 500);

      await admin.from("admin_audit_log").insert({
        actor_id: user.id,
        subject_user_id: targetId,
        event: "customer.updated",
        details: {
          fields: ["name", "email", "phone", "plan", "monthly_limit", "account_status"],
          account_status: accountStatus,
          plan_status: planStatus,
          monthly_upload_limit: uploadLimit,
        },
      });
      return json({ ok: true, message: "গ্রাহকের তথ্য আপডেট হয়েছে।" });
    }

    if (action === "send_password_reset") {
      if (!profile.email) return json({ error: "এই অ্যাকাউন্টে ইমেইল নেই।" }, 400);
      const { error } = await admin.auth.resetPasswordForEmail(profile.email, {
        redirectTo: SITE_ORIGIN + "/account.html?mode=recover",
      });
      if (error) return json({ error: "রিসেট ইমেইল পাঠানো যায়নি: " + error.message }, 500);
      await admin.from("admin_audit_log").insert({
        actor_id: user.id,
        subject_user_id: targetId,
        event: "customer.password_reset_sent",
        details: { email: profile.email },
      });
      return json({ ok: true, message: "পাসওয়ার্ড রিসেটের ইমেইল পাঠানো হয়েছে।" });
    }

    if (action === "delete_customer") {
      const { data: ownedApps, error: appsError } = await admin
        .from("apps")
        .select("id,apk_path,logo_path")
        .eq("owner_id", targetId);
      if (appsError) return json({ error: "গ্রাহকের অ্যাপ তালিকা পড়া যায়নি।" }, 500);

      const apkPaths = (ownedApps || []).map((app) => app.apk_path).filter(Boolean);
      const logoPaths = (ownedApps || []).map((app) => app.logo_path).filter(Boolean);
      if (apkPaths.length) {
        const { error } = await admin.storage.from("apks").remove(apkPaths);
        if (error) return json({ error: "গ্রাহকের APK ফাইল সরানো যায়নি।" }, 500);
      }
      if (logoPaths.length) {
        const { error } = await admin.storage.from("app-logos").remove(logoPaths);
        if (error) return json({ error: "গ্রাহকের লোগো সরানো যায়নি।" }, 500);
      }
      if ((ownedApps || []).length) {
        const { error } = await admin.from("apps").delete().eq("owner_id", targetId);
        if (error) return json({ error: "গ্রাহকের অ্যাপ মুছতে পারেনি।" }, 500);
      }
      await admin.from("admin_audit_log").insert({
        actor_id: user.id,
        subject_user_id: null,
        event: "customer.deleted",
        details: { user_id: targetId, removed_apps: (ownedApps || []).length },
      });
      const { error } = await admin.auth.admin.deleteUser(targetId);
      if (error) return json({ error: "অ্যাকাউন্ট মুছতে পারেনি: " + error.message }, 500);
      return json({ ok: true, message: "গ্রাহক অ্যাকাউন্ট ও তার অ্যাপ মুছে ফেলা হয়েছে।" });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("admin-user-action failed", error);
    return json({ error: "সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।" }, 500);
  }
});
