const STORAGE_KEY = 'manhwas_cache_v1';
const CONFIG_KEY = 'manhwas_api_config_v1';

const STATUS_ORDER = { Lendo: 1, Aguardando: 2, Pausado: 3, Finalizado: 4 };

let items = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
let config = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');

const el = {
  grid: document.getElementById('grid'),
  search: document.getElementById('searchInput'),
  filter: document.getElementById('statusFilter'),
  sync: document.getElementById('syncStatus'),
  modal: document.getElementById('itemModal'),
  form: document.getElementById('itemForm'),
  modalTitle: document.getElementById('modalTitle'),
  btnDelete: document.getElementById('btnDelete')
};

function setSync(text) { el.sync.textContent = text; }

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function saveCache() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function configureApi() {
  const url = prompt('Cole a URL do Apps Script (/exec):', config?.url || '');
  if (!url) return;
  const token = prompt('Digite o TOKEN configurado no script:', config?.token || '');
  if (!token) return;
  config = { url: url.trim(), token: token.trim() };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  fetchFromCloud();
}

async function fetchFromCloud() {
  if (!config?.url || !config?.token) {
    setSync('Configure ⚙️');
    return;
  }
  setSync('Sincronizando...');
  try {
    const res = await fetch(`${config.url}?token=${encodeURIComponent(config.token)}`);
    const json = await res.json();
    if (!json.ok) throw new Error(json.error);
    items = json.data;
    saveCache();
    render();
    setSync('Sincronizado');
  } catch (err) {
    setSync('Erro ao sincronizar');
    console.error(err);
  }
}

async function postCloud(payload) {
  if (!config?.url || !config?.token) return;
  setSync('Salvando...');
  try {
    // text/plain evita erro de preflight CORS no Google Apps Script
    const res = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: config.token })
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error);
    setSync('Salvo');
    return json;
  } catch (err) {
    setSync('Erro ao salvar');
    console.error(err);
  }
}

function render() {
  const q = el.search.value.toLowerCase().trim();
  const f = el.filter.value;

  const filtered = items
    .filter(it => {
      const matchText = it.titulo.toLowerCase().includes(q) || it.gancho.toLowerCase().includes(q);
      if (!matchText) return false;
      if (f === 'Todos') return true;
      if (f === 'Incerto') return it.incerto;
      return it.status === f;
    })
    .sort((a, b) => {
      const sDiff = (STATUS_ORDER[a.status] || 9) - (STATUS_ORDER[b.status] || 9);
      if (sDiff !== 0) return sDiff;
      return (b.atualizado_em || '').localeCompare(a.atualizado_em || '');
    });

  if (!filtered.length) {
    el.grid.innerHTML = '<p style="color:var(--muted)">Nenhuma obra encontrada.</p>';
    return;
  }

  el.grid.innerHTML = filtered.map(it => `
    <article class="card" data-id="${escapeHtml(it.id)}">
      <div class="card-head">
        <h3 class="card-title">${escapeHtml(it.titulo)}</h3>
        <span class="tag">${escapeHtml(it.status)}</span>
      </div>
      <div class="cap-row">
        <span class="cap-num ${it.incerto ? 'incerto' : ''}">
          ${it.incerto ? '~' : ''}Cap. ${it.capitulo}
        </span>
        <div class="cap-controls">
          <button data-delta="-1">-1</button>
          <button data-delta="1" class="btn-primary">+1</button>
        </div>
      </div>
      ${it.gancho ? `<p class="gancho">${escapeHtml(it.gancho)}</p>` : ''}
      <div class="card-foot">
        <span>${it.atualizado_em ? `Atualizado: ${it.atualizado_em}` : 'Sem data'}</span>
        <div>
          ${it.link ? `<a href="${escapeHtml(it.link)}" target="_blank" rel="noopener">Abrir</a> · ` : ''}
          <button class="link-btn" data-edit="1">Editar</button>
        </div>
      </div>
    </article>
  `).join('');
}

function openModal(item = null) {
  el.modalTitle.textContent = item ? 'Editar Obra' : 'Nova Obra';
  document.getElementById('itemId').value = item?.id || '';
  document.getElementById('titulo').value = item?.titulo || '';
  document.getElementById('capitulo').value = item?.capitulo ?? 1;
  document.getElementById('status').value = item?.status || 'Lendo';
  document.getElementById('incerto').checked = Boolean(item?.incerto);
  document.getElementById('gancho').value = item?.gancho || '';
  document.getElementById('link').value = item?.link || '';
  el.btnDelete.classList.toggle('hidden', !item);
  el.modal.showModal();
}

el.grid.addEventListener('click', async (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const item = items.find(i => i.id === card.dataset.id);
  if (!item) return;

  if (e.target.dataset.delta) {
    const delta = Number(e.target.dataset.delta);
    item.capitulo = Math.max(0, Number((item.capitulo + delta).toFixed(1)));
    item.incerto = false; // ao avançar manualmente, assume que o capítulo agora está confirmado
    item.atualizado_em = new Date().toISOString().split('T')[0];
    saveCache();
    render();
    await postCloud({ action: 'upsert', item });
  } else if (e.target.dataset.edit) {
    openModal(item);
  }
});

el.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('itemId').value || String(Date.now());
  const item = {
    id,
    titulo: document.getElementById('titulo').value.trim(),
    capitulo: Number(document.getElementById('capitulo').value),
    status: document.getElementById('status').value,
    incerto: document.getElementById('incerto').checked,
    gancho: document.getElementById('gancho').value.trim(),
    link: document.getElementById('link').value.trim(),
    atualizado_em: new Date().toISOString().split('T')[0]
  };

  const idx = items.findIndex(i => i.id === id);
  if (idx >= 0) items[idx] = item;
  else items.unshift(item);

  saveCache();
  render();
  el.modal.close();
  await postCloud({ action: 'upsert', item });
});

el.btnDelete.addEventListener('click', async () => {
  const id = document.getElementById('itemId').value;
  if (!id || !confirm('Remover esta obra da lista?')) return;
  items = items.filter(i => i.id !== id);
  saveCache();
  render();
  el.modal.close();
  await postCloud({ action: 'delete', id });
});

document.getElementById('btnAdd').addEventListener('click', () => openModal());
document.getElementById('btnCancel').addEventListener('click', () => el.modal.close());
document.getElementById('btnConfig').addEventListener('click', configureApi);
el.search.addEventListener('input', render);
el.filter.addEventListener('change', render);

render();
fetchFromCloud();