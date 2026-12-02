function dadosIniciaisPerfil() {
  const usuario = window.AACD?.usuario || {};
  const email = usuario.email || '';
  return {
    nome: usuario.nome || usuario.nome_completo || usuario.responsavel || email || 'Carregando perfil...',
    email,
    cargo: usuario.perfil === 'aacd' ? 'Equipe AACD' : 'Instituição parceira',
  };
}

function createProfileMenu(button) {
  const email = window.AACD?.usuario?.email || '';
  const initial = Array.from(email.trim())[0]?.toLocaleUpperCase() || '?';
  button.textContent = initial;
  button.setAttribute('aria-label', `Abrir menu de perfil de ${email || 'usuário'}`);
  if (button.closest('.profile-menu')) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'profile-menu';
  button.parentNode.insertBefore(wrapper, button);
  wrapper.appendChild(button);

  const perfilInicial = dadosIniciaisPerfil();
  const settingsHref = window.AACD?.usuario?.perfil === 'instituicao'
    ? 'Tela_Configuracoes_Parceira.html'
    : 'Tela_Configuracoes.html';

  const menu = document.createElement('div');
  menu.className = 'profile-dropdown';
  menu.id = 'profileMenu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <div class="profile-summary">
      <span class="profile-summary-avatar"><i class="bi bi-person" aria-hidden="true"></i></span>
      <div>
        <strong>${window.AACD?.escapeHtml(perfilInicial.nome) || 'Carregando perfil...'}</strong>
        <small>${window.AACD?.escapeHtml(perfilInicial.cargo) || ''}</small>
        <small>${window.AACD?.escapeHtml(perfilInicial.email) || ''}</small>
      </div>
    </div>
    <div class="profile-menu-links">
      <button class="profile-menu-action" type="button" role="menuitem" data-profile-action="open"><i class="bi bi-person" aria-hidden="true"></i>Meu perfil</button>
      <a href="${settingsHref}" role="menuitem"><i class="bi bi-gear" aria-hidden="true"></i>Configurações</a>
    </div>
    <a class="profile-logout" href="Tela_Login.html" role="menuitem"><i class="bi bi-box-arrow-right" aria-hidden="true"></i>Sair da conta</a>
  `;
  wrapper.appendChild(menu);
  button.id = 'profileMenuButton';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'profileMenu');
}

function createProfileModal() {
  if (document.querySelector('#profileDetailsModal')) return;

  const modal = document.createElement('div');
  modal.className = 'profile-modal';
  modal.id = 'profileDetailsModal';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="profile-modal-backdrop" data-profile-action="close"></div>
    <section class="profile-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="profileDetailsTitle">
      <header class="profile-modal-header">
        <div>
          <span class="profile-modal-eyebrow">Minha conta</span>
          <h2 id="profileDetailsTitle">Meu perfil</h2>
        </div>
        <button class="profile-modal-close" type="button" aria-label="Fechar" data-profile-action="close">&times;</button>
      </header>
      <div class="profile-modal-body">
        <div class="profile-modal-identity">
          <span class="profile-modal-avatar"><i class="bi bi-person" aria-hidden="true"></i></span>
          <div><strong>Carregando perfil...</strong><span></span></div>
        </div>
        <div class="profile-fields">
          <label><span>Nome de acesso</span><input id="profileNameField" type="text" readonly /></label>
          <label><span>E-mail</span><input id="profileEmailField" type="email" readonly /></label>
          <label><span>Tipo de conta</span><input id="profileRoleField" type="text" readonly /></label>
          <label><span>Instituição</span><input id="profileInstitutionField" type="text" readonly /></label>
        </div>
      </div>
      <footer class="profile-modal-footer">
        <button class="profile-modal-secondary" type="button" data-profile-action="close">Fechar</button>
      </footer>
    </section>
  `;
  document.body.appendChild(modal);
}

function createNotificationMenu(button) {
  const telaParceira = document.querySelector(
    '.partner-app, .partner-orders-app, .partner-materials-app, .partner-messages-app, .partner-settings-app',
  );
  if (telaParceira || window.AACD?.usuario?.perfil === 'instituicao') return;

  let wrapper = button.closest('.notification-menu');
  if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.className = 'notification-menu';
    button.parentNode.insertBefore(wrapper, button);
    wrapper.appendChild(button);
  }
  button.classList.add('notification-button');
  button.id = 'notificationButton';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'notificationPanel');

  let panel = wrapper.querySelector('#notificationPanel');
  if (!panel) {
    panel = document.createElement('section');
    panel.className = 'notification-panel';
    panel.id = 'notificationPanel';
    panel.setAttribute('aria-labelledby', 'notificationTitle');
    panel.innerHTML = `
      <header class="notification-header"><h2 id="notificationTitle">Notificações</h2><button type="button" id="markNotificationsRead">Marcar como lidas</button></header>
      <div class="notification-list"></div>
      <p class="notification-empty">Você está em dia!</p>`;
    wrapper.appendChild(panel);
  }

  const list = panel.querySelector('.notification-list');
  const empty = panel.querySelector('.notification-empty');
  const markRead = panel.querySelector('#markNotificationsRead') || panel.querySelector('.notification-mark-read');
  let badge = button.querySelector('.notification-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'notification-badge';
    button.appendChild(badge);
  }

  const readKey = `aacd3d.notificacoes.lidas.${window.AACD?.usuario?.id || 'aacd'}`;
  const readAllKey = `aacd3d.notificacoes.tudo-lido.${window.AACD?.usuario?.id || 'aacd'}`;
  const preferenceKey = 'aacd3d.notificacoes.aacd';
  let readIds = new Set();
  let notifications = [];
  let readAllAt = 0;
  try { readIds = new Set(JSON.parse(localStorage.getItem(readKey) || '[]')); } catch { /* usa conjunto vazio */ }
  try { readAllAt = Number(localStorage.getItem(readAllKey) || 0) || 0; } catch { readAllAt = 0; }

  function isRead(item) {
    if (readIds.has(item.id)) return true;
    const parsedTime = item.date ? new Date(item.date).getTime() : 0;
    const notificationTime = Number.isFinite(parsedTime) ? parsedTime : 0;
    return readAllAt > 0 && notificationTime > 0 && notificationTime <= readAllAt;
  }

  function preferences() {
    try {
      return { aacd: true, estoque: true, manutencao: false, ...JSON.parse(localStorage.getItem(preferenceKey) || '{}') };
    } catch {
      return { aacd: true, estoque: true, manutencao: false };
    }
  }

  function age(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return 'Agora';
    if (minutes < 60) return `Há ${minutes} min`;
    if (minutes < 1440) return `Há ${Math.floor(minutes / 60)} h`;
    return date.toLocaleDateString('pt-BR');
  }

  function updateCount() {
    const unread = notifications.filter((item) => !isRead(item)).length;
    badge.textContent = unread;
    badge.hidden = unread === 0;
    if (markRead) markRead.disabled = unread === 0;
    list.classList.toggle('is-empty', unread === 0);
    empty.classList.toggle('visible', unread === 0);
  }

  function render() {
    const unreadNotifications = notifications.filter((item) => !isRead(item));
    list.innerHTML = unreadNotifications.length
      ? unreadNotifications.map((item) => `
        <a class="notification-item unread" href="${item.href}" data-notification-id="${window.AACD.escapeHtml(item.id)}">
          <span class="notification-icon ${item.type}"><i class="bi ${item.icon}" aria-hidden="true"></i></span>
          <span><strong>${window.AACD.escapeHtml(item.title)}</strong><small>${window.AACD.escapeHtml(item.text)}</small><time>${window.AACD.escapeHtml(age(item.date))}</time></span>
        </a>`).join('')
      : '';
    list.querySelectorAll('.notification-item').forEach((item) => {
      item.addEventListener('click', () => {
        readIds.add(item.dataset.notificationId);
        localStorage.setItem(readKey, JSON.stringify([...readIds].slice(-300)));
        render();
      });
    });
    updateCount();
  }

  async function loadNotifications() {
    if (!window.AACD?.api) return;
    const config = preferences();
    const [institutions, solicitacoes, alerts, printers] = await Promise.all([
      window.AACD.api('/instituicoes', { query: { limit: 100 } }).catch(() => ({ data: [] })),
      config.aacd ? window.AACD.api('/solicitacoes', { query: { limit: 100 } }).catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      config.estoque ? window.AACD.api('/estoque/alertas', { query: { limit: 100 } }).catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      config.manutencao ? window.AACD.api('/impressoras', { query: { limit: 100 } }).catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
    ]);
    const novas = [];
    if (config.aacd) {
      const institutionNames = new Map(
        (institutions.data || []).map(institution => [institution.id, institution.nome || 'Instituição'])
      );
      const conversations = (institutions.data || [])
        .filter(institution => !['pendente', 'rejeitada', 'recusada', 'inativa', 'desativada'].includes(
          String(institution.status || '').toLowerCase()
        ));

      await Promise.all(conversations.map(async (institution) => {
        try {
          const result = await window.AACD.api('/mensagens', {
            query: { instituicao_id: institution.id, limit: 100 }
          });
          const messages = Array.isArray(result) ? result : result?.data || [];

          messages
            .filter(message => message.remetente_id !== window.AACD?.usuario?.id)
            .forEach(message => {
              novas.push({
                id: `mensagem:${message.id}`,
                type: 'message',
                title: 'Nova mensagem',
                text: `${institutionNames.get(institution.id)}: ${String(message.conteudo || '').slice(0, 100)}`,
                href: 'Tela_Mensagens.html',
                icon: 'bi-chat-dots',
                date: message.criado_em || message.created_at,
              });
            });
        } catch {
          // A falta de uma conversa não invalida as demais notificações.
        }
      }));
    }
    (institutions.data || []).filter((item) => String(item.status).toLowerCase() === 'pendente').forEach((item) => {
      novas.push({
        id: `instituicao:${item.id}:pendente`,
        type: 'critical',
        title: 'Nova solicitação de instituição',
        text: `${item.nome || 'Instituição'} aguarda avaliação.`,
        href: 'Tela_Instituicoes.html',
        icon: 'bi-building',
        date: item.criado_em || item.created_at,
      });
    });
    (solicitacoes.data || []).filter((item) => ['pendente', 'aceita', 'em_producao', 'concluida'].includes(item.status)).forEach((item) => {
      if (item.status === 'concluida') {
        novas.push({
          id: `pedido:${item.id}:concluida`,
          type: 'printer',
          title: 'Pedido concluído',
          text: `A solicitação ${window.AACD.fmt.idCurto(item.id)} foi concluída pela instituição.`,
          href: 'Tela_Pedidos.html',
          icon: 'bi-check-circle',
          date: item.concluido_em || item.updated_at || item.atualizado_em || null,
        });
        return;
      }
      novas.push({
        id: `pedido:${item.id}:${item.status}`,
        type: item.status === 'em_producao' ? 'printer' : 'critical',
        title: item.status === 'em_producao' ? 'Pedido em produção' : 'Pedido pendente',
        text: `Solicitação ${window.AACD.fmt.idCurto(item.id)} precisa de acompanhamento.`,
        href: 'Tela_Pedidos.html',
        icon: 'bi-clipboard-check',
        date: item.criado_em || item.created_at,
      });
    });
    (alerts.data || []).filter((item) => {
      const situation = String(item.situacao || '').toLowerCase();
      return situation === 'baixo' || situation === 'esgotado' || situation.includes('crit');
    }).forEach((item) => {
      const situation = String(item.situacao || '').toLowerCase();
      const esgotado = situation === 'esgotado' || Number(item.saldo_atual || 0) <= 0;
      novas.push({
        id: `estoque:${item.instituicao_id || 'rede'}:${item.material_id}:${situation}`,
        type: 'critical',
        title: esgotado ? 'Estoque esgotado' : 'Estoque baixo',
        text: `${item.material || 'Material'}: ${Number(item.saldo_atual || 0)} ${item.unidade || 'g'} disponíveis.`,
        href: 'Tela_Materiais.html',
        icon: 'bi-box-seam',
        date: null,
      });
    });
    (printers.data || []).filter((item) => item.status === 'indisponivel').forEach((item) => {
      novas.push({
        id: `impressora:${item.id}:indisponivel`,
        type: 'critical',
        title: 'Impressora indisponível',
        text: `${item.nome || 'Impressora'} está fora de operação.`,
        href: 'Tela_Impressoras.html',
        icon: 'bi-printer',
        date: item.atualizado_em || item.updated_at,
      });
    });
    notifications = novas.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    render();
  }

  const close = () => {
    panel.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    document.querySelectorAll('.profile-dropdown.is-open').forEach((profilePanel) => {
      profilePanel.classList.remove('is-open');
      profilePanel.closest('.profile-menu')?.querySelector('.user-avatar')?.setAttribute('aria-expanded', 'false');
    });
    const isOpen = panel.classList.toggle('is-open');
    button.setAttribute('aria-expanded', String(isOpen));
  });
  if (markRead) {
    markRead.addEventListener('click', () => {
      notifications.forEach((item) => readIds.add(item.id));
      readAllAt = Date.now();
      localStorage.setItem(readKey, JSON.stringify([...readIds].slice(-300)));
      localStorage.setItem(readAllKey, String(readAllAt));
      list.innerHTML = '';
      list.classList.add('is-empty');
      badge.textContent = '0';
      badge.hidden = true;
      markRead.disabled = true;
      empty.classList.add('visible');
    });
  }
  window.addEventListener('aacd3d-notificacoes-preferencias', () => {
    loadNotifications().catch(() => {});
  });
  document.addEventListener('click', (event) => {
    if (!wrapper.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
  list.innerHTML = '';
  updateCount();
  loadNotifications().catch(() => {
    notifications = [];
    render();
  });
  window.setInterval(() => loadNotifications().catch(() => {}), 5000);
}

const profileButtons = document.querySelectorAll('.user-avatar');
profileButtons.forEach(createProfileMenu);
createProfileModal();
document.querySelectorAll('[aria-label="Notificações"]').forEach(createNotificationMenu);

function normalizeProfileMenuLinks() {
  document.querySelectorAll('.profile-menu').forEach((profileMenu) => {
    const links = profileMenu.querySelector('.profile-menu-links');
    if (!links) return;

    links.querySelectorAll('a[href^="mailto:"]').forEach((link) => link.remove());

    const settingsHref = window.AACD?.usuario?.perfil === 'instituicao'
      ? 'Tela_Configuracoes_Parceira.html'
      : 'Tela_Configuracoes.html';

    let profileAction = links.querySelector('[data-profile-action="open"]');

    if (!profileAction) {
      const legacyProfileLink = [...links.querySelectorAll('a')].find((link) =>
        /Meu perfil|person/i.test(link.textContent || link.innerHTML)
      );

      if (legacyProfileLink) {
        profileAction = document.createElement('button');
        profileAction.className = 'profile-menu-action';
        profileAction.type = 'button';
        profileAction.setAttribute('role', 'menuitem');
        profileAction.dataset.profileAction = 'open';
        profileAction.innerHTML = legacyProfileLink.innerHTML;
        legacyProfileLink.replaceWith(profileAction);
      }
    }

    let settingsLink = [...links.querySelectorAll('a')].find((link) =>
      /Configurações/i.test(link.textContent || '')
    );

    if (!settingsLink) {
      settingsLink = document.createElement('a');
      settingsLink.setAttribute('role', 'menuitem');
      links.appendChild(settingsLink);
    }

    settingsLink.href = settingsHref;
    settingsLink.innerHTML = '<i class="bi bi-gear" aria-hidden="true"></i>Configurações';
  });
}

normalizeProfileMenuLinks();

document.querySelectorAll('.profile-menu').forEach((profileMenu) => {
  const profileMenuButton = profileMenu.querySelector('.user-avatar');
  const menu = profileMenu.querySelector('.profile-dropdown');
  const logout = profileMenu.querySelector('.profile-logout');
  const profileAction = profileMenu.querySelector('[data-profile-action="open"]');
  if (!profileMenuButton || !menu) return;

  profileMenuButton.addEventListener('click', (event) => {
    event.stopPropagation();
    document.querySelectorAll('.notification-panel.is-open').forEach((notificationPanel) => {
      notificationPanel.classList.remove('is-open');
      notificationPanel.closest('.notification-menu')?.querySelector('.notification-button')?.setAttribute('aria-expanded', 'false');
    });
    const isOpen = menu.classList.toggle('is-open');
    profileMenuButton.setAttribute('aria-expanded', String(isOpen));
  });

  const closeMenu = () => {
    menu.classList.remove('is-open');
    profileMenuButton.setAttribute('aria-expanded', 'false');
  };

  document.addEventListener('click', (event) => {
    if (!profileMenu.contains(event.target)) closeMenu();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });

  if (logout) {
    logout.addEventListener('click', (event) => {
      event.preventDefault();
      if (!window.confirm('Deseja realmente sair da sua conta?')) return;
      if (window.AACD) window.AACD.logout();
      else window.location.href = 'Tela_Login.html';
    });
  }

  profileAction?.addEventListener('click', () => {
    closeMenu();
    const profileModal = document.querySelector('#profileDetailsModal');
    profileModal.classList.add('is-open');
    profileModal.setAttribute('aria-hidden', 'false');
    profileModal.querySelector('.profile-modal-close')?.focus();
  });
});

const profileModal = document.querySelector('#profileDetailsModal');
profileModal?.querySelectorAll('[data-profile-action="close"]').forEach((element) => {
  element.addEventListener('click', () => {
    profileModal.classList.remove('is-open');
    profileModal.setAttribute('aria-hidden', 'true');
  });
});

// ---- Dados reais do usuário logado ---------------------------------------
// Os dados do perfil vêm de /api/auth/me. A edição de nome/cargo não tem rota
// no backend ainda, por isso os campos ficam somente leitura.
async function preencherPerfil() {
  if (!window.AACD?.usuario) return;
  let perfil = { ...window.AACD.usuario };
  try { perfil = { ...perfil, ...(await window.AACD.api('/auth/me')) }; } catch { /* usa a sessão */ }

  const nome = perfil.nome || perfil.nome_completo || perfil.responsavel || perfil.email;
  const cargo = perfil.perfil === 'aacd' ? 'Equipe AACD' : 'Instituição parceira';
  const iniciais = String(nome).replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
    .slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
  let instituicao = perfil.perfil === 'aacd' ? 'AACD Central' : 'Instituição parceira';

  document.querySelectorAll('.profile-summary strong, .profile-modal-identity strong').forEach((el) => { el.textContent = nome; });
  document.querySelectorAll('.profile-summary small:nth-of-type(1), .profile-modal-identity span').forEach((el) => { el.textContent = cargo; });
  document.querySelectorAll('.profile-summary small:nth-of-type(2)').forEach((el) => { el.textContent = perfil.email; });
  document.querySelectorAll('.profile-summary-avatar, .profile-modal-avatar').forEach((el) => { el.textContent = iniciais; });
  const nomeField = profileModal?.querySelector('#profileNameField');
  const emailField = profileModal?.querySelector('#profileEmailField');
  const roleField = profileModal?.querySelector('#profileRoleField');
  const institutionField = profileModal?.querySelector('#profileInstitutionField');
  if (nomeField) nomeField.value = nome;
  if (emailField) emailField.value = perfil.email || '';
  if (roleField) roleField.value = cargo;

  if (perfil.perfil === 'instituicao' && perfil.instituicao_id) {
    try {
      const dados = await window.AACD.api(`/instituicoes/${perfil.instituicao_id}`);
      instituicao = dados.nome || instituicao;
    } catch { /* mantém o rótulo seguro */ }
  }

  if (institutionField) institutionField.value = instituicao;
}
preencherPerfil();

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && profileModal?.classList.contains('is-open')) {
    profileModal.classList.remove('is-open');
    profileModal.setAttribute('aria-hidden', 'true');
  }
});
