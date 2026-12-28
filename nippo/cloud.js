/* 共有ログインと Supabase への保存。画面側には db / downloads の2つだけを渡す */
{
const cfg = window.NIPPO_CONFIG;
const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "nippo-auth" } });
const $ = i => document.getElementById(i);
let ready; const loggedIn = new Promise(r => ready = r);
const subs = {};

async function pull(table) {
  const { data, error } = await sb.from(table).select("id,data").limit(10000);
  if (error) throw error;
  subs[table]?.ok({ docs: data.map(x => ({ id: x.id, data: () => x.data })) });
}
const pullAll = () => Promise.all(Object.keys(subs).map(t => pull(t).catch(e => console.log(e))));
document.addEventListener("visibilitychange", () => { if (!document.hidden) pullAll(); });
addEventListener("online", pullAll);
setInterval(() => { if (!document.hidden) pullAll(); }, 60000);

const db = {
  doc(path) {
    const [table, id] = path.split("/");
    return {
      async set(data) {
        const { error } = await sb.from(table).upsert({ id, data, updated_at: new Date().toISOString() });
        if (error) throw error;
        pull(table).catch(e => console.log(e));
      },
      async delete() {
        const { error } = await sb.from(table).delete().eq("id", id);
        if (error) throw error;
        pull(table).catch(e => console.log(e));
      }
    };
  },
  collection: table => ({ onSnapshot(ok, ng) { subs[table] = { ok }; pull(table).catch(e => ng?.(e)); } })
};
const downloads = {
  async save({ filename, data }) {
    const file = new File([data], filename, { type: "application/pdf" });
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: filename });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
};
window.claude = { use: async n => n === "downloads" ? downloads : n === "db" ? (await loggedIn, db) : null };

/* ---- ログイン画面 ---- */
let signup = false;
const face = t => {
  $("aTitle").textContent = signup ? "共通アカウントを作る" : "ログイン";
  $("aHelp").textContent = signup ? "最初の1回だけの作業です。ここで決めたメールアドレスとパスワードを、日報を書く全員で使います。" : "会社で共通のメールアドレスとパスワードを入れてください。";
  $("aGo").textContent = signup ? "作る" : "ログイン";
  $("aSwap").textContent = signup ? "ログインに戻る" : "初めて使う（共通アカウントを作る）";
  $("aPass").autocomplete = signup ? "new-password" : "current-password";
  $("aMsg").textContent = t || "";
};
const say = e => {
  const m = String(e?.message || e);
  if (/Invalid login/i.test(m)) return "メールアドレスかパスワードが違います。";
  if (/not confirmed/i.test(m)) return "確認メールのリンクをまだ開いていません。メールを確認してください。";
  if (/Database error|signup_closed/i.test(m)) return "共通アカウントはもう作られています。ログインしてください。";
  if (/rate limit/i.test(m)) return "メールの送信回数が上限です。1時間ほど待ってからお試しください。";
  if (/password/i.test(m)) return "パスワードは8文字以上の、推測されにくいものにしてください。";
  if (/fetch|network/i.test(m)) return "通信できませんでした。電波を確認してください。";
  return "うまくいきませんでした：" + m;
};
const enter = () => { $("auth").hidden = true; $("out").hidden = false; ready(); pullAll(); };
$("aSwap").onclick = () => { signup = !signup; face(); };
$("aForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("aMail").value.trim(), password = $("aPass").value;
  if (!email || password.length < 8) { $("aMsg").textContent = "メールアドレスと8文字以上のパスワードを入れてください。"; return; }
  $("aGo").disabled = true; $("aMsg").textContent = "";
  try {
    const { data, error } = signup ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (data.session) { $("aPass").value = ""; enter(); }
    else { signup = false; face("確認メールを送りました。メールのリンクを開いたあと、この画面に戻ってログインしてください（リンク先がエラー表示でも確認は済んでいます）。"); }
  } catch (x) { console.log(x); $("aMsg").textContent = say(x); }
  $("aGo").disabled = false;
};
$("out").onclick = async () => {
  if (!$("out").dataset.sure) { $("out").dataset.sure = 1; $("out").textContent = "本当にログアウト"; setTimeout(() => { delete $("out").dataset.sure; $("out").textContent = "ログアウト"; }, 4000); return; }
  await sb.auth.signOut({ scope: "local" });
  try { localStorage.removeItem("nippo-draft"); localStorage.removeItem("nippo-name"); } catch {}
  location.reload();
};
face();
sb.auth.getSession().then(({ data }) => { if (data.session) enter(); else $("auth").hidden = false; }, () => { $("auth").hidden = false; });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
}
