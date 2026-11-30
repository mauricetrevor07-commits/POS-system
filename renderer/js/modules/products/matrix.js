const ProductsMatrix = {
  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading Products...</div>';

    try {
      const response = await fetch('/templates/products.html');
      if (!response.ok) throw new Error('Products template not found');

      container.innerHTML = await response.text();

      this.attachGlobalEvents();
      await this.loadList();

    } catch (error) {
      console.error(error);
      container.innerHTML = `<p style="color:red; padding:20px;">Failed to load Inventory: ${error.message}</p>`;
    }
  },

  attachGlobalEvents() {
    document.getElementById('btnViewInventory')?.addEventListener('click', () => this.switchView('inventory'));
    document.getElementById('btnViewMatrix')?.addEventListener('click', () => this.switchView('matrix'));
    document.getElementById('btnExportTemplate')?.addEventListener('click', () => this.exportStockTemplate());
    document.getElementById('btnImportStock')?.addEventListener('click', () => this.openImportModal());
    document.getElementById('btnAddProduct')?.addEventListener('click', () => this.openModal());
    document.getElementById('btnManageCategories')?.addEventListener('click', () => this.openCategoryModal());

    const filters = ['prodSearchInput', 'prodCatFilter', 'prodStockFilter'];
    filters.forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => this.applyFilters());
      document.getElementById(id)?.addEventListener('change', () => this.applyFilters());
    });
  },

  switchView(mode) {
    this.viewMode = mode;
    const invBtn = document.getElementById('btnViewInventory');
    const matBtn = document.getElementById('btnViewMatrix');
    
    if (mode === 'inventory') {
      document.getElementById('inventoryViewContainer').classList.remove('hidden');
      document.getElementById('matrixViewContainer').classList.add('hidden');
      invBtn.className = 'btn btn-sm btn-primary';
      matBtn.className = 'btn btn-sm btn-outline';
    } else {
      document.getElementById('inventoryViewContainer').classList.add('hidden');
      document.getElementById('matrixViewContainer').classList.remove('hidden');
      invBtn.className = 'btn btn-sm btn-outline';
      matBtn.className = 'btn btn-sm btn-primary';
      this.renderMatrixView();
    }
  },

  async loadList() {
    const tbody = document.getElementById('productListBody');

    try {
      const [prodRes, catRes] = await Promise.all([
        DB._fetch('/api/products'),
        DB._fetch('/api/products/categories').catch(() => [])
      ]);
      this.products = Array.isArray(prodRes) ? prodRes : [];
      this.categories = Array.isArray(catRes) ? catRes : [];

      this.populateCategoryFilter();
      this.applyFilters();

    } catch (e) {
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="color:var(--danger); padding:20px; font-weight:bold;">
        Failed to load products: ${e.message}
        </td></tr>`;
      }
    }
  },

  populateCategoryFilter() {
    const select = document.getElementById('prodCatFilter');
    if (!select) return;
    const currentVal = select.value || 'all';
    const names = new Set(this.categories.map(c => c.name));
    this.products.forEach(p => {if (p.category) names.add(p.category); });

    select.innerHTML = '<option value="all">All Categories</option>' +
    Array.from(names).sort().map(n => `<option value="${Utils.escapeHtml(n)}">${Utils.escapeHtml(n)}</option>`).join(' ');
    select.value = currentVal;
  },

  formatAttributesSummary(attrs) {
    if (!attrs || typeof attrs !== 'object') return '';
    const entries = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
    if (!entries.length) return '';
    return entries.map(([k, v]) => `${Utils.escapeHtml(String(v))}`).join(' &bull; ');
  },


  bulkApplyCategoryDiscount(wsPct, distPct) {
    document.querySelectorAll('tr[data-prod-id]').forEach(tr => {
      const retailInput = tr.querySelector('.matrix-retail');
      const wsInput = tr.querySelector('.matrix-ws');
      const distInput = tr.querySelector('.matrix-dist');
      if (!retailInput) return;
      
      const retail = parseFloat(retailInput.value) || 0;
      wsInput.value = (Math.round(retail * (1 - wsPct / 100) * 100) / 100).toFixed(2);
      distInput.value = (Math.round(retail * (1 - distPct / 100) * 100) / 100).toFixed(2);
    });
  },

  async saveCategoricalPricesMatrix() {
    const rows = document.querySelectorAll('tr[data-prod-id]');
    const updates = [];
    
    rows.forEach(tr => {
      const id = tr.getAttribute('data-prod-id');
      const retail = parseFloat(tr.querySelector('.matrix-retail').value) || 0;
      const ws = parseFloat(tr.querySelector('.matrix-ws').value) || null;
      const dist = parseFloat(tr.querySelector('.matrix-dist').value) || null;
      updates.push({ id, price: retail, wholesale_price: ws, distributor_price: dist });
    });

    try {
      await DB._fetch('/api/products/bulk-tier-prices', {
        method: 'POST',
        body: JSON.stringify({ updates })
      });
      Utils.toast('Tier prices saved!', 'success');
      this.loadList();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },
};