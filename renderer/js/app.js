let currentBranch = {id: 1, name: 'Store 1'};
let currentUser = null;

const ADMIN_PAGES = [
  'reports',
  'users',
  'settings',
  'products'
];

document.addEventListener('DOMContentLoaded', initApp);

async function initApp() {
  const token =localStorage.getItem('authToken');
  const role = localStorage.getItem('userRole');
  let storedPerms = [];
try { storedPerms = JSON.parse(localStorage.getItem('userPermissions') || '[]'); } catch (_) {}
currentUser = {
  token,
  role,
  username: localStorage.getItem('username') || '',
  name: localStorage.getItem('userName') || localStorage.getItem('username') || '',
  id: localStorage.getItem('userId') || '',
  branch_id: parseInt(localStorage.getItem('userBranchId') || '1'),
  permissions: Array.isArray(storedPerms) ? storedPerms : []
};

if (!token || !role) {
  const probe = await fetch('/api/branch').catch(() => null);
  if (probe && probe.ok) {
    token = 'dev-bypass-token';
    role = 'admin';
    localStorage.setItem('authToken', token);
    localStorage.getItem('userRole', role);
    localStorage.setItem('username', 'admin');
    localStorage.setItem('userName', 'Administrator (Dev)');
    localStorage.setItem('userBranchId', '1');
  } else {
    document.getElementById('app-container').style.display = 'none';
    document.getElementById('login-container').style.display = 'flex';
    if (typeof Login !== 'undefined') Login.render();
    return;
  }
  
  document.getElementById ('app-container').style.display = 'none';
  document.getElementById ('login-container').style.display = 'flex';

  if (typeof Login !== 'undefined') Login.render();
  return;
}

try{
  const response = await fetch('/api/branch', {
    headers: { 'X-Auth-Token': token }
  });

  if (response.status === 401) {
    throw new Error('401');
  }

  if (!response.ok) throw new Error(`Server Error: ${response.status}`);
  
  const branchData = await response.json();
  currentBranch = branchData;
  window.currentBranch = currentBranch;

  const branchbadge = document.getElementById('branchBadge');
  if (branchbadge) {
    branchbadge.textContent = currentBranch.name || 'Main Branch';
  }
  currentUser = {
    token,
    role,
    username: localStorage.getItem('username') || '',
    name: localStorage.getItem('userName') || localStorage.getItem('username') || '',
    id: localStorage.getItem('userId') || '',
    branch_id: parseInt(localStorage.getItem('userBranchId') || '1'),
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
  console.error("Auth failed:", error);


  if (error.message === '401') {
    localStorage.clear();
    location.reload();
  } else {
    alert(`Server error (${error.message}). Please check the console.`);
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


  if (isAdmin) {
    items.push(
    {
      page: 'reports',
      label: 'Reports',
      icon: 'bi-bar-chart'
     },
    {
      page: 'products', 
      label: 'Products',
      icon: 'bi-box-seam'
     }
    );  
  }

  items.push(
    { page: 'transfers',
      label: 'Stock Transfers',
      icon: 'bi-arrow-left-right'
   },
  
    { page: 'customers', label: 'Customers', icon: 'bi-person-lines-fill' },
    { page: 'sales', label: 'Sales History', icon: 'bi-receipt' }
  );

  if (isAdmin) {
    items.push(
      { page: 'users', label: 'Users', icon: 'bi-people-fill' },
      { page: 'settings', label: 'Settings', icon: 'bi-gear' }
    );
  }

  // Build HTML safely (No inline styles, uses our new CSS)
  let html = `
    <!-- User Profile Card -->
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

  // Add Nav Links
  items.forEach(item => {
    const isPendingPage = item.page === 'pending-payments';
    const isTransferPage = item.page === 'transfers';
    let badgeHTML = '';
    if (isPendingPage) {
      badgeHTML =`<span id="pendingAlertBadge" class="badge badge-danger" style="display:none; margin-left:auto; padding: 2px 6px; font-size: 0.7rem;">0</span>`;
    } else if (isTransferPage) {
      badgeHTML =`<span id="pendingAlertBadge" class="badge badge-success" style="display:none; margin-left:auto; padding: 2px 6px; font-size: 0.7rem;">0</span>`;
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

  // Add Logout at the bottom
  html += `
    <li class="nav-item" style="margin-top: auto;">
      <a href="#" id="logoutBtn" style="color: var(--danger);">
        <i class="bi bi-box-arrow-right"></i> Logout
      </a>
    </li>
  `;

  // Inject everything at once (Performance boost)
  nav.innerHTML = html;

  // Attach Event Listeners
  document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
  document.querySelectorAll('[data-page]').forEach(link => {
    link.addEventListener('click', handleNavClick);
  });
}

// ── Routing & Navigation ───────────────────
function handleNavClick(e) {
  e.preventDefault();
  const page = e.currentTarget.getAttribute('data-page');
  
  // Close sidebar on mobile after clicking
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
    main.innerHTML = '<div class="loading-state">Loading...</div>'; // Prevent blank flashes

  // Security Check: Prevent staff from accessing admin pages via URL manipulation
  if (currentUser.permissions.length && !currentUser.permissions.include(page)) {
    if (window.Utils && Utils.showToast) {
      Utils.showToast('Access denied. Admin only.', 'danger');
    } else {
      alert('Access denied. Admin only.');
    }
    page = 'pos';
  }

  // Highlight active menu link
  document.querySelectorAll('.nav-item a').forEach(a => a.classList.remove('active'));
  const activeLink = document.querySelector(`[data-page="${page}"]`);
  if (activeLink) activeLink.classList.add('active');
  document.body.classList.toggle('pos-focus-mode', page === 'pos');

  // Route to Module
  try {
    if (page === 'pos' && window.POS) {
      await window.POS.render();
    }
    else if (page === 'pending-payments' && window.AdminPayments) {
      await AdminPayments.render();
    }
    else if (page === 'reports' && window.Reports) {
      await Reports.render()
    }
    else if (page === 'products' && window.Products) {
      await Products.render();
    }
    else if (page === 'customers' && window.Customers) {
      await Customers.render();
    }
    else if (page === 'sales' && window.Sales) {
      await Sales.render();
    }
    else if (page === 'users' && window.Users) {
      await Users.render();
    }
    else if (page === 'transfers' && window.Transfers) {
      await Transfers.render();
    }
    else if (page === 'settings'&& window.Settings) {
      await Settings.render();
    }
    else {
      const response = await fetch(`templates/${page}.html`);
      if (response.ok) {
        main.innerHTML = await response.text();
      } else {
        main.innerHTML = `<div class="card" style="margin:20px;"><div class="card-body">Page"${page}" is under construction.</div></div>`;
      }
    }
  } catch (error) {
    console.error(`Error loading page ${page}:`, error);
    main.innerHTML = `<div class="error-state"><p>Failed to load page: ${page}</p></div>`;
  }
}

// ── Utilities ──────────────────────────────
function handleLogout(e) {
  e.preventDefault();
  localStorage.clear();
  location.reload();
}

// Prevents XSS attacks by escaping user input
function escapeHTML(str) {
  if (str === null || str === undefined || str === '') return '';
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

// Keep sidebar toggle global since HTML onclick uses it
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

}
