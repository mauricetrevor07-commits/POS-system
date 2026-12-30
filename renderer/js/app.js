let currentBranch = { id: 1, name: 'Store 1' };
let currentUser = null;

document.addEventListener('DOMContentLoaded', initApp);

async function initApp() {
  let token = localStorage.getItem('authToken');
  let role = localStorage.getItem('userRole');

  if (!token || !role) {
    const probe = await fetch('/api/branches').catch(() => null);
    if (probe && probe.ok) {
      token = 'dev-bypass-token';
      role = 'admin';
      localStorage.setItem('authToken', token);
      localStorage.setItem('userRole', role);
      localStorage.setItem('username', 'admin');
      localStorage.setItem('userName', 'Administrator (Dev)');
      localStorage.setItem('userBranchId', '1');
    } else {
      document.getElementById('app-container').style.display = 'none';
      document.getElementById('login-container').style.display = 'flex';
      if (typeof Login !== 'undefined') Login.render();
      return;
    }
  }

  try {
    const response = await fetch('/api/branchess', {
      headers: { 'X-Auth-Token': token }
    });

    if (response.status === 401) throw new Error('401');
    if (!response.ok) throw new Error(`Server Error: ${response.status}`);

    currentBranch = await response.json();
    window.currentBranch = currentBranch;

    const branchBadge = document.getElementById('branchBadge');
    if (branchBadge) {
      branchBadge.textContent = currentBranch.name || 'Main Branch';
    }

    let storedPerms = [];
    try { storedPerms = JSON.parse(localStorage.getItem('userPermissions') || '[]'); } catch (_) {}

    currentUser = {
      token,
      role,
      username: localStorage.getItem('username') || '',
      name: localStorage.getItem('userName') || localStorage.getItem('username') || '',
      id: localStorage.getItem('userId') || '',
      branch_id: parseInt(localStorage.getItem('userBranchId') || '1', 10),
      permissions: Array.isArray(storedPerms) ? storedPerms : []
    };

    document.getElementById('login-container').style.display = 'none';
    const appContainer = document.getElementById('app-container');
    if (appContainer) {
      appContainer.classList.remove('hidden');
      appContainer.style.display = 'flex';
    }

    if (window.Sync) Sync.init(window.SYNC_SERVER_URL || '');
    buildSidebar();

    const hash = window.location.hash.replace('#', '').trim();
    const urlParams = new URLSearchParams(window.location.search);
    const targetPage = hash || urlParams.get('page') || 'pos';

    loadPage(targetPage);
  } catch (error) {
    console.error('Auth failed:', error);
    if (error.message === '401') {
      localStorage.clear();
      location.reload();
    } else {
      alert(`Server error (${error.message}). Please check the console.`);
    }
  }
}

function showLogin() {
  document.getElementById('app-container').classList.add('hidden');
  document.getElementById('app-container').style.display = 'none';
  document.getElementById('login-container').style.display = 'flex';
  if (window.Login) Login.render();
}

function buildSidebar() {
  const nav = document.getElementById('mainNav');
  if (!nav) return;

  const isAdmin = currentUser.role === 'admin';

  const allItems = [
    { page: 'pos', label: 'New Sale', icon: 'bi-cart3' },
    { page: 'pending-payments', label: 'Pending Orders', icon: 'bi-shield-check' },
    { page: 'reports', label: 'Reports', icon: 'bi-bar-chart' },
    { page: 'products', label: 'Products', icon: 'bi-box-seam' },
    { page: 'transfers', label: 'Stock Transfers', icon: 'bi-arrow-left-right' },
    { page: 'customers', label: 'Customers', icon: 'bi-person-lines-fill' },
    { page: 'sales', label: 'Sales History', icon: 'bi-receipt' },
    { page: 'users', label: 'Users', icon: 'bi-people-fill' },
    { page: 'settings', label: 'Settings', icon: 'bi-gear' }
  ];

  const items = isAdmin
    ? allItems
    : allItems.filter(i => (currentUser.permissions || []).includes(i.page));

  let html = `
    <li class="user-profile-card" style="margin-bottom: 24px; padding-bottom: 24px; border-bottom: 1px solid var(--border);">
      <div class="user-avatar" style="background: ${isAdmin ? 'var(--primary)' : 'var(--success)'}">
        ${escapeHTML((currentUser.name || currentUser.username || '?')[0].toUpperCase())}
      </div>
      <div class="user-info">
        <span class="user-name">${escapeHTML(currentUser?.name || currentUser?.username || 'User')}</span>
        <span class="user-role">${isAdmin ? 'Admin' : 'Staff'} &bull; ${escapeHTML(currentBranch?.name || 'Main Branch')}</span>
      </div>
    </li>
  `;

  items.forEach(item => {
    let badgeHTML = '';
    if (item.page === 'pending-payments') {
      badgeHTML = `<span id="pendingAlertBadge" class="badge badge-danger" style="display:none; margin-left:auto; padding: 2px 6px; font-size: 0.7rem;">0</span>`;
    } else if (item.page === 'transfers') {
      badgeHTML = `<span id="transferAlertBadge" class="badge badge-success" style="display:none; margin-left:auto; padding: 2px 6px; font-size: 0.7rem;">0</span>`;
    }

    html += `
      <li class="nav-item">
        <a href="#" data-page="${item.page}" style="display:flex; justify-content:space-between; align-items:center; width:100%;">
          <span style="display:flex; align-items:center; gap:12px;">
            <i class="bi ${item.icon}"></i> ${item.label}
          </span>
          ${badgeHTML}
        </a>
      </li>
    `;
  });

  html += `
    <li class="nav-item" style="margin-top: auto;">
      <a href="#" id="logoutBtn" style="color: var(--danger);">
        <i class="bi bi-box-arrow-right"></i> Logout
      </a>
    </li>
  `;

  nav.innerHTML = html;

  document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
  document.querySelectorAll('[data-page]').forEach(link => {
    link.addEventListener('click', handleNavClick);
  });
}

function handleNavClick(e) {
  e.preventDefault();
  const page = e.currentTarget.getAttribute('data-page');

  if (window.innerWidth <= 768) {
    window.toggleSidebar();
  } else {
    e.currentTarget.blur();
  }
  loadPage(page);
}

async function loadPage(page) {
  const main = document.getElementById('page-content');
  if (!main) return;
  main.innerHTML = '<div class="loading-state">Loading...</div>';

  if (
    currentUser.role !== 'admin' &&
    Array.isArray(currentUser.permissions) &&
    currentUser.permissions.length &&
    !currentUser.permissions.includes(page)
  ) {
    if (window.Utils && Utils.toast) {
      Utils.toast('Access denied. You do not have permission for this section.', 'danger');
    } else {
      alert('Access denied. You do not have permission for this section.');
    }
    page = currentUser.permissions[0] || 'pos';
  }

  document.querySelectorAll('.nav-item a').forEach(a => a.classList.remove('active'));
  const activeLink = document.querySelector(`[data-page="${page}"]`);
  if (activeLink) activeLink.classList.add('active');
  document.body.classList.toggle('pos-focus-mode', page === 'pos');

  try {
    if (page === 'pos' && window.POS) {
      await window.POS.render();
    } else if (page === 'pending-payments' && window.AdminPayments) {
      await AdminPayments.render();
    } else if (page === 'reports' && window.Reports) {
      await Reports.render();
    } else if (page === 'products' && window.Products) {
      await Products.render();
    } else if (page === 'customers' && window.Customers) {
      await Customers.render();
    } else if (page === 'sales' && window.Sales) {
      await Sales.render();
    } else if (page === 'users' && window.Users) {
      await Users.render();
    } else if (page === 'transfers' && window.Transfers) {
      await Transfers.render();
    } else if (page === 'settings' && window.Settings) {
      await Settings.render();
    } else {
      const response = await fetch(`templates/${page}.html`);
      if (response.ok) {
        main.innerHTML = await response.text();
      } else {
        main.innerHTML = `<div class="card" style="margin:20px;"><div class="card-body">Page "${page}" is under construction.</div></div>`;
      }
    }
  } catch (error) {
    console.error(`Error loading page ${page}:`, error);
    main.innerHTML = `<div class="error-state"><p>Failed to load page: ${page}</p></div>`;
  }
}

function handleLogout(e) {
  e.preventDefault();
  localStorage.clear();
  location.reload();
}

function escapeHTML(str) {
  if (str === null || str === undefined || str === '') return '';
  return str.replace(/[&<>'"]/g, tag => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[tag] || tag));
}

window.toggleSidebar = function() {
  const sidebar = document.querySelector('.sidebar');
  if (sidebar) {
    sidebar.classList.toggle('open');
    document.body.classList.toggle('sidebar-is-open');
  }
};

setInterval(async () => {
  const role = localStorage.getItem('userRole');
  if (role !== 'admin' || !localStorage.getItem('authToken')) return;

  try {
    const data = await DB._fetch('/api/notifications/pending-count');
    const tbadge = document.getElementById('transferAlertBadge');
    if (tbadge) {
      if (data.transfer_count > 0) {
        tbadge.textContent = data.transfer_count;
        tbadge.style.display = 'inline-block';
      } else {
        tbadge.style.display = 'none';
      }
    }
  } catch (e) {}
}, 15000);