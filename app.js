/* TZ OFFICE app: liga o painel ao Supabase (login, dados ao vivo e vídeos). */
const SUPA = 'https://jhwdnftfgdngwuicresy.supabase.co';
const SUPA_KEY = 'sb_publishable_HJXoN32Obq_RQvRwQttNEw_8ZRoohij';
const sb = supabase.createClient(SUPA, SUPA_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const PREFIXO = window.APP_PREFIXO || '';
const NOME_APP = window.APP_NOME || 'TZ OFFICE';
const col = c => PREFIXO + c;

function criarBanco() {
  const urls = {};
  const ouvintes = new Map(); // colecao -> Set de funções de recarga
  const canais = new Map();

  async function hidratar(c, docs) {
    if (c !== 'roteiros' && c !== 'roteiros_es' && c !== 'reels_teste' && c !== 'youtube' && c !== 'imagens' && c !== 'imagens_es') return;
    const todos = docs.flatMap(d => [d.data.video_path, d.data.thumb_path, d.data.image_path, ...(Array.isArray(d.data.imagens) ? d.data.imagens : [])]);
    const faltam = [...new Set(todos.filter(p => p && !urls[p]))];
    if (faltam.length) {
      const { data } = await sb.storage.from('videos').createSignedUrls(faltam, 12 * 3600);
      (data || []).forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    }
    docs.forEach(d => {
      const p = d.data.video_path; d.data.video_url = p && urls[p] ? urls[p] : ''; const tp = d.data.thumb_path; d.data.thumb_url = tp && urls[tp] ? urls[tp] : ''; const ip = d.data.image_path; if (ip) d.data.image_url = urls[ip] || '';
      if (Array.isArray(d.data.imagens)) d.data.imagens_url = d.data.imagens.map(x => urls[x]).filter(Boolean);
    });
  }
  async function buscar(c) {
    const { data, error } = await sb.from('docs').select('id,data,version,updated_at').eq('colecao', col(c));
    if (error) throw error;
    await hidratar(c, data);
    return data;
  }
  function snapDoc(d) { return { id: d?.id, exists: !!d, data: () => (d ? d.data : undefined) }; }

  function ouvir(c, recarga) {
    if (!ouvintes.has(c)) ouvintes.set(c, new Set());
    ouvintes.get(c).add(recarga);
    if (!canais.has(c)) {
      let t = null;
      const ch = sb.channel('docs-' + col(c))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'colecao=eq.' + col(c) },
          () => { clearTimeout(t); t = setTimeout(() => ouvintes.get(c).forEach(f => f()), 250); })
        .subscribe();
      canais.set(c, ch);
    }
    recarga();
    return () => ouvintes.get(c).delete(recarga);
  }
  function refazerTudo() { ouvintes.forEach(s => s.forEach(f => f())); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refazerTudo(); });
  addEventListener('online', refazerTudo);

  function doc(c, id) {
    return {
      async update(campos) {
        const { error } = await sb.rpc('doc_merge', { p_colecao: col(c), p_id: id, p_patch: campos });
        if (error) throw error;
      },
      async set(data) {
        const { error } = await sb.from('docs').upsert({ colecao: col(c), id, data });
        if (error) throw error;
      },
      async delete() {
        const { error } = await sb.from('docs').delete().eq('colecao', col(c)).eq('id', id);
        if (error) throw error;
      },
      onSnapshot(cb, erro) {
        return ouvir(c, () => buscar(c).then(l => cb(snapDoc(l.find(d => d.id === id))), erro || console.error));
      },
    };
  }
  function consulta(c, ordem, lim) {
    return {
      orderBy(campo, dir) { return consulta(c, [campo, dir || 'asc'], lim); },
      limit(n) { return consulta(c, ordem, n); },
      doc(id) { return doc(c, id); },
      onSnapshot(cb, erro) {
        return ouvir(c, () => buscar(c).then(l => {
          if (ordem) {
            const [f, dir] = ordem, s = dir === 'desc' ? -1 : 1;
            l.sort((a, b) => ((a.data[f] ?? 0) > (b.data[f] ?? 0) ? 1 : (a.data[f] ?? 0) < (b.data[f] ?? 0) ? -1 : 0) * s);
          }
          if (lim) l = l.slice(0, lim);
          cb({ docs: l.map(snapDoc) });
        }, erro || console.error));
      },
    };
  }
  return {
    doc(path) { const [c, id] = path.split('/'); return doc(c, id); },
    collection(c) { return consulta(c, null, null); },
  };
}

/* ---------- login ---------- */
function telaLogin(msg) {
  const el = document.getElementById('login');
  el.hidden = false;
  document.getElementById('lgMsg').textContent = msg || '';
}
async function entrar(ev) {
  ev.preventDefault();
  const email = document.getElementById('lgEmail').value.trim(), senha = document.getElementById('lgSenha').value;
  const criar = ev.submitter && ev.submitter.id === 'lgCriar';
  const m = document.getElementById('lgMsg');
  m.textContent = criar ? 'Criando acesso…' : 'Entrando…';
  const r = criar ? await sb.auth.signUp({ email, password: senha }) : await sb.auth.signInWithPassword({ email, password: senha });
  if (r.error) { m.textContent = traduz(r.error.message); return; }
  if (criar && !r.data.session) { m.textContent = 'Acesso criado! Avise o Claude para liberar a tua conta, depois toque em Entrar.'; return; }
  if (criar) { m.textContent = 'Acesso criado! Avise o Claude para liberar a tua conta.'; }
}
function traduz(t) {
  if (/Invalid login/i.test(t)) return 'E-mail ou senha errados.';
  if (/Email not confirmed/i.test(t)) return 'Falta liberar a conta: avise o Claude.';
  if (/at least 6/i.test(t)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/already registered/i.test(t)) return 'Esse e-mail já tem acesso: toque em Entrar.';
  return t;
}
async function sair() { await sb.auth.signOut(); location.reload(); }

/* ---------- liga no painel ---------- */
window.iniciarApp = async function (conectar) {
  document.getElementById('lgForm').addEventListener('submit', entrar);
  document.addEventListener('click', e => { if (e.target.id === 'btSair') sair(); });
  let ligado = false;
  const tentar = async (sessao) => {
    if (!sessao) { telaLogin(); return; }
    const { data: dono, error } = await sb.rpc('e_dono');
    if (error || !dono) { telaLogin('Conta ainda não liberada. Avise o Claude e depois entre de novo.'); await sb.auth.signOut(); return; }
    document.getElementById('login').hidden = true;
    if (!ligado) { ligado = true; conectar(criarBanco()); setTimeout(mostrarBannerPush, 1500); }
  };
  const { data } = await sb.auth.getSession();
  await tentar(data.session);
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' && !ligado) tentar(s); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
};

/* ---------- notificações (Web Push) ---------- */
const VAPID_PUB = 'BE4DJt4kyhTkMBzcsg6LwN2YWbnjKDrtUgQm67m72P4VXBFGIjUebQHwd3y4ZnmZUwoxxneDeTQZCFq1BGApcvI';
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function idAparelho(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return 'a' + [...new Uint8Array(h)].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('');
}
async function ativarPush(msg) {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      msg.textContent = /iPhone|iPad/.test(navigator.userAgent) ? 'No iPhone, abra o ' + NOME_APP + ' pelo ícone da tela inicial (não pelo Safari) para ativar.' : 'Este navegador não aceita notificações.';
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { msg.textContent = 'Notificações bloqueadas. Libere nos Ajustes do celular → Notificações → ' + NOME_APP + '.'; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUB) });
    const id = await idAparelho(sub.endpoint);
    const { error } = await sb.from('docs').upsert({ colecao: col('push'), id, data: { sub: sub.toJSON(), criado: Date.now(), aparelho: navigator.userAgent.slice(0, 120) } });
    if (error) throw error;
    msg.textContent = '✅ Notificações ativadas neste aparelho.';
    document.getElementById('pushBanner')?.remove();
  } catch (e) { msg.textContent = 'Não deu para ativar: ' + (e.message || e); }
}
function mostrarBannerPush() {
  if (!('Notification' in window) || Notification.permission === 'granted' || localStorage.getItem(PREFIXO + 'pushDispensado')) return;
  const d = document.createElement('div');
  d.id = 'pushBanner';
  d.className = 'band';
  d.innerHTML = `<div class="card row" style="align-items:center;margin:10px 0"><b style="flex:1 1 220px">🔔 Quer ser avisado quando um vídeo ficar pronto para aprovar?</b>
    <button type="button" id="pushSim">Ativar avisos</button><button type="button" class="ghost sm" id="pushNao">Agora não</button><span class="mut" id="pushMsg" role="status" style="flex:1 1 100%"></span></div>`;
  document.querySelector('nav')?.after(d);
  d.querySelector('#pushSim').onclick = () => ativarPush(d.querySelector('#pushMsg'));
  d.querySelector('#pushNao').onclick = () => { localStorage.setItem(PREFIXO + 'pushDispensado', '1'); d.remove(); };
}
document.addEventListener('click', e => { if (e.target.id === 'btPush') ativarPush(document.getElementById('pushMsgRod')); });
