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

    if (action === "update_site_settings") {
      const { data: currentSettings, error: readSettingsError } = await admin
        .from("site_settings").select("*").eq("id", 1).maybeSingle();
      if (readSettingsError) return json({ error: "সাইট সেটিংস পড়া যায়নি: " + readSettingsError.message }, 500);
      const input = { ...(currentSettings || {}), ...(body.settings || body) };
      const tickerEnabled = input.ticker_enabled;
      const tickerDirection = input.ticker_direction;
      const tickerText = input.ticker_text;
      const tickerBackground = input.ticker_background_color ?? "#1b3268";
      const tickerTextColor = input.ticker_text_color ?? "#f5f7ff";
      const tickerAccent = input.ticker_accent_color ?? "#83e3c5";
      const promoEnabled = input.promo_enabled ?? false;
      const promoTitle = input.promo_title ?? "";
      const promoBody = input.promo_body ?? "";
      const promoImagePath = input.promo_image_path ?? "";
      const promoLinkLabel = input.promo_link_label ?? "";
      const promoLinkUrl = input.promo_link_url ?? "";
      const footerTitle = input.footer_title;
      const footerAbout = input.footer_about;
      const contactEmail = input.contact_email;
      const developerName = input.developer_name;
      const footerImagePath = input.footer_image_path ?? "";
      if (typeof tickerEnabled !== "boolean") return json({ error: "নিউজ টিকারের চালু/বন্ধ অবস্থা নির্বাচন করুন।" }, 400);
      if (tickerDirection !== "left" && tickerDirection !== "right") return json({ error: "টিকারের চলার দিক সঠিক নয়।" }, 400);
      if (typeof tickerText !== "string" || tickerText.length > 12000) return json({ error: "নিউজের লেখা ১২,০০০ অক্ষরের মধ্যে রাখুন।" }, 400);
      const tickerMessages = tickerText.split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean);
      if (tickerMessages.length > 12 || tickerMessages.some((line: string) => line.length > 1000)) {
        return json({ error: "সর্বোচ্চ ১২টি নিউজ বার্তা দিন; প্রতিটি ১,০০০ অক্ষরের মধ্যে হতে হবে।" }, 400);
      }
      if (typeof footerTitle !== "string" || footerTitle.length > 48) return json({ error: "ফুটারের নাম ৪৮ অক্ষরের মধ্যে রাখুন।" }, 400);
      if (typeof footerAbout !== "string" || footerAbout.length > 500) return json({ error: "সাইটের পরিচিতি ৫০০ অক্ষরের মধ্যে রাখুন।" }, 400);
      if (typeof contactEmail !== "string" || (contactEmail && !validEmail(contactEmail))) return json({ error: "সঠিক যোগাযোগের ইমেইল দিন।" }, 400);
      if (typeof developerName !== "string" || developerName.length > 80) return json({ error: "ডেভেলপার/পরিচালকের নাম ৮০ অক্ষরের মধ্যে রাখুন।" }, 400);
      const colorPattern = /^#[0-9a-f]{6}$/i;
      if (![tickerBackground, tickerTextColor, tickerAccent].every((color: unknown) => typeof color === "string" && colorPattern.test(color))) {
        return json({ error: "টিকারের জন্য সঠিক HEX রং বেছে নিন।" }, 400);
      }
      if (typeof promoEnabled !== "boolean") return json({ error: "প্রচারের চালু/বন্ধ অবস্থা নির্বাচন করুন।" }, 400);
      if (typeof promoTitle !== "string" || promoTitle.length > 100) return json({ error: "প্রচারের শিরোনাম ১০০ অক্ষরের মধ্যে রাখুন।" }, 400);
      if (typeof promoBody !== "string" || promoBody.length > 1600) return json({ error: "প্রচারের বিবরণ ১,৬০০ অক্ষরের মধ্যে রাখুন।" }, 400);
      if (typeof promoLinkLabel !== "string" || promoLinkLabel.length > 36) return json({ error: "প্রচার বাটনের লেখা ৩৬ অক্ষরের মধ্যে রাখুন।" }, 400);
      if (typeof promoLinkUrl !== "string" || promoLinkUrl.length > 2048) return json({ error: "প্রচারের লিংক সর্বোচ্চ ২,০৪৮ অক্ষরের হতে পারে।" }, 400);
      if (promoLinkUrl) {
        try {
          const promoUrl = new URL(promoLinkUrl, SITE_ORIGIN);
          if (!(["http:", "https:"].includes(promoUrl.protocol))) throw new Error("bad protocol");
        } catch {
          return json({ error: "প্রচারের জন্য বৈধ http:// বা https:// লিংক দিন।" }, 400);
        }
      }
      const validImagePath = (path: unknown) => typeof path === "string" &&
        (path === "" || (/^site\/[A-Za-z0-9._/-]{1,220}\.(png|jpg|webp)$/i.test(path) && !path.includes("..")));
      if (!validImagePath(promoImagePath) || !validImagePath(footerImagePath)) {
        return json({ error: "প্রচারের বা ফুটারের ছবির ঠিকানা সঠিক নয়।" }, 400);
      }

      const saveRecord = {
        id: 1,
        ticker_enabled: tickerEnabled,
        ticker_direction: tickerDirection,
        ticker_text: tickerText.trim(),
        ticker_background_color: tickerBackground.toLowerCase(),
        ticker_text_color: tickerTextColor.toLowerCase(),
        ticker_accent_color: tickerAccent.toLowerCase(),
        promo_enabled: promoEnabled,
        promo_title: promoTitle.trim(),
        promo_body: promoBody.trim(),
        promo_image_path: promoImagePath,
        promo_link_label: promoLinkLabel.trim(),
        promo_link_url: promoLinkUrl.trim(),
        footer_title: footerTitle.trim() || "MlpAPK",
        footer_about: footerAbout.trim(),
        contact_email: contactEmail.trim().toLowerCase(),
        developer_name: developerName.trim(),
        footer_image_path: footerImagePath,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      };
      const { data: savedSettings, error: settingsError } = await admin.from("site_settings")
        .upsert(saveRecord, { onConflict: "id" })
        .select("id,ticker_enabled,ticker_direction,ticker_text,ticker_background_color,ticker_text_color,ticker_accent_color,promo_enabled,promo_title,promo_body,promo_image_path,promo_link_label,promo_link_url,footer_title,footer_about,contact_email,developer_name,footer_image_path,updated_at")
        .single();
      if (settingsError) return json({ error: "হোমপেজ সেটিংস সংরক্ষণ হয়নি: " + settingsError.message }, 500);
      await admin.from("admin_audit_log").insert({
        actor_id: user.id,
        event: "site.updated",
        details: { fields: ["ticker", "promotion", "footer"], ticker_enabled: tickerEnabled, ticker_direction: tickerDirection, ticker_messages: tickerMessages.length },
      });
      return json({ ok: true, message: "পরিবর্তন ডেটাবেসে সংরক্ষিত হয়েছে।", settings: savedSettings });
    }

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
      if (!validEmail(email)) {
        return json({ error: "সঠিক ইমেইল ঠিকানা দিন।" }, 400);
      }
      if (phone.length > 24) return json({ error: "ফোন নম্বরটি খুব বড়।" }, 400);
      if (!Number.isInteger(uploadLimit) || uploadLimit < 0 || uploadLimit > 100) {
        return json({ error: "মাসিক আপলোড সীমা ০ থেকে ১০০-এর মধ্যে দিন।" }, 400);
      }
      if (planStatus === "paid" && (!paidUntil || Number.isNaN(paidUntil.getTime()) || paidUntil <= new Date())) {
        return json({ error: "পেইড মেয়াদ শেষের একটি ভবিষ্যৎ তারিখ দিন।" }, 400);
      }

      const previousProfile = {
        email: profile.email,
        display_name: profile.display_name,
        phone: profile.phone,
        account_status: profile.account_status,
        plan_status: profile.plan_status,
        monthly_upload_limit: profile.monthly_upload_limit,
        paid_until: profile.paid_until,
      };
      const { data: authData, error: userError } = await admin.auth.admin.getUserById(targetId);
      if (userError || !authData.user) return json({ error: "গ্রাহকের লগইন অ্যাকাউন্ট পাওয়া যায়নি।" }, 404);

      const authUpdate: {
        email?: string;
        email_confirm?: boolean;
        user_metadata?: Record<string, unknown>;
        ban_duration?: string;
      } = {};
      if (email !== profile.email) {
        authUpdate.email = email;
        authUpdate.email_confirm = true;
      }
      if (displayName !== profile.display_name) {
        authUpdate.user_metadata = { ...(authData.user.user_metadata || {}), display_name: displayName };
      }
      if (accountStatus !== profile.account_status) {
        authUpdate.ban_duration = accountStatus === "suspended" ? "876000h" : "none";
      }

      if (Object.keys(authUpdate).length) {
        const { error: authUpdateError } = await admin.auth.admin.updateUserById(targetId, authUpdate);
        if (authUpdateError) return json({ error: "লগইন তথ্য আপডেট হয়নি: " + authUpdateError.message }, 400);
      }

      const { data: savedProfile, error: profileUpdateError } = await admin.from("profiles").update({
        email,
        display_name: displayName,
        phone: phone || null,
        account_status: accountStatus,
        plan_status: planStatus,
        monthly_upload_limit: uploadLimit,
        paid_until: planStatus === "paid" ? paidUntil!.toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq("id", targetId)
        .select("id,email,display_name,phone,account_status,plan_status,monthly_upload_limit,paid_until,updated_at")
        .maybeSingle();
      if (profileUpdateError || !savedProfile) {
        let rollbackNote = "";
        if (Object.keys(authUpdate).length) {
          const rollbackAuth = await admin.auth.admin.updateUserById(targetId, {
            email: authData.user.email,
            email_confirm: Boolean(authData.user.email_confirmed_at),
            user_metadata: authData.user.user_metadata || {},
            ban_duration: profile.account_status === "suspended" ? "876000h" : "none",
          });
          if (rollbackAuth.error) rollbackNote = " লগইন তথ্য আগের অবস্থায় ফেরানো যায়নি; অ্যাকাউন্টটি যাচাই করুন.";
        }
        return json({
          error: "প্রোফাইলে পরিবর্তন সংরক্ষণ হয়নি: " + (profileUpdateError?.message || "গ্রাহকের রেকর্ড পাওয়া যায়নি।") + rollbackNote,
        }, 500);
      }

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
      return json({ ok: true, message: "গ্রাহকের তথ্য সংরক্ষিত হয়েছে।", customer: savedProfile });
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
