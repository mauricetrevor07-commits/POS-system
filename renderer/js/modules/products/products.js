const Products = {
  products: [],
  viewMode: 'inventory',
  categories: [],

  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading Products...</div>';

    try {
      const response = await fetch('/templates/products.html');
      if (!response.ok) throw new Error('Products template not found');

      container.innerHTML = await response.text();

      this.attachGlobalEvents();
      await this.loadData();

    } catch (error) {
      console.error(error);
      container.innerHTML = `<p style="color:red; padding:20px;">Failed to load Inventory: ${error.message}</p>`;
    }
  },

  async loadData() {
    try {
      const [prodRes, catRes] = await Promise.all([
        DB._fetch('/api/products'),
        DB._fetch('/api/products/categories').catch(() => [])
      ]);
      this.products = Array.isArray(prodRes) ? prodRes : [];
      this.categories = Array.isArray(catRes) ? catRes : [];

      if (this.viewMode === 'inventory') {
        ProductsInventory.render(this.products, this.categories);
      } else {
        ProductsMatrix.render(this.products, this.categories);
      }
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },

  attachGlobalEvents() {
    document.getElementById('btnViewInventory')?.addEventListener('click', () => this.switchView('inventory'));
    document.getElementById('btnViewMatrix')?.addEventListener('click', () => this.switchView('matrix'));
    document.getElementById('btnExportTemplate')?.addEventListener('click', () => ProductsExcel.exportTemplate());
    document.getElementById('btnImportStock')?.addEventListener('click', () => ProductsExcel.openImportModal());
    document.getElementById('btnAddProduct')?.addEventListener('click', () => ProductsInventory.openModal());
    document.getElementById('btnManageCategories')?.addEventListener('click', () => ProductsCategories.openModal());
  },

  switchView(mode) {
    this.viewMode = mode;
    document.getElementById('inventoryViewContainer').classList.toggle('hidden', mode !== 'inventory');
    document.getElementById('matrixViewContainer').classList.toggle('hidden', mode !== 'matrix');
    document.getElementById('btnViewInventory').className = mode === 'inventory' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';
    document.getElementById('btnViewMatrix').className = mode === 'matrix' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';

    this.loadData();
  },

  openModal(...args) {
  return ProductsInventory.openModal(...args);
},
};

window.openExternalStockModal = async () => {
  const products = await DB._fetch('/api/products').catch(() => []);
  const role = (typeof currentUser !== 'undefined' && currentUser?.role) || localStorage.getItem('userRole') || 'staff';
  const userBranch = (typeof currentUser !== 'undefined' && currentUser?.branch_id) || parseInt(localStorage.getItem('userBranchId') || '1', 10);

  const { close } = Utils.showModal({
    title: '<i class="bi bi-box-arrow-in-down" style="color:var(--success);"></i> Receive External Manufacturer Stock',
    size: 'large',
    content: `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:14px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Supplier / Manufacturer Company *</label>
          <input type="text" id="extSupplierName" class="form-control" placeholder="e.g. Simba Hardware Ltd" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Receiving Branch</label>
          ${role === 'admin' ? `
            <select id="extBranchId" class="form-control">
              <option value="1" ${userBranch === 1 ? 'selected' : ''}>Branch 1 (Nairobi)</option>
              <option value="2" ${userBranch === 2 ? 'selected' : ''}>Branch 2</option>
            </select>
          ` : `<input type="hidden" id="extBranchId" value="${userBranch}" /><div class="form-control" style="background:var(--bg-body);">Branch ${userBranch}</div>`}
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">Attach Delivery Note (PDF) *</label>
        <input type="file" id="extDeliveryPdf" class="form-control" accept="application/pdf" />
        <small class="text-muted">Upload the supplier's signed delivery note PDF (no prices required).</small>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">Notes (optional)</label>
        <input type="text" id="extNotes" class="form-control" placeholder="e.g. Batch # / truck reg..." />
      </div>

      <div style="border-top:1px solid var(--border); padding-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <strong>Products Received (No Price Entry)</strong>
          <button type="button" id="btnAddExtRow" class="btn btn-sm btn-outline"><i class="bi bi-plus-lg"></i> Add Item</button>
        </div>
        <div id="extItemsRows" style="display:flex; flex-direction:column; gap:10px;"></div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="btnCancelExtStock">Cancel</button>
      <button class="btn btn-success" id="btnSubmitExtStock"><i class="bi bi-check-lg"></i> Save Stock Receipt</button>
    `
  });

  const addRow = () => {
    const row = document.createElement('div');
    row.className = 'ext-item-row';
    row.style.cssText = 'display:flex; gap:10px; align-items:center; background:var(--bg-body); padding:10px 12px; border-radius:8px; border:1px solid var(--border);';
    row.innerHTML = `
      <div style="flex:3; position:relative;">
        <input type="hidden" class="ext-prod-id" />
        <input type="text" class="form-control ext-prod-search" autocomplete="off" placeholder="Search product name or barcode..." />
        <div class="ext-prod-dropdown" style="display:none; position:absolute; top:100%; left:0; right:0; z-index:60; background:#fff; border:1px solid #cbd5e1; border-radius:6px; max-height:200px; overflow-y:auto; box-shadow:0 8px 20px rgba(0,0,0,0.12);"></div>
      </div>
      <div style="flex:1; font-size:0.8rem; color:var(--text-muted); text-align:center;" class="ext-stock-level">Stock: -</div>
      <div style="flex:1;">
        <input type="number" min="0.1" step="any" class="form-control ext-qty-input" placeholder="Qty" />
      </div>
      <button type="button" class="btn btn-danger btn-sm btn-remove-ext"><i class="bi bi-trash"></i></button>
    `;

    const inp = row.querySelector('.ext-prod-search');
    const hid = row.querySelector('.ext-prod-id');
    const lvl = row.querySelector('.ext-stock-level');
    const drop = row.querySelector('.ext-prod-dropdown');

    inp.addEventListener('input', () => {
      hid.value = '';
      lvl.textContent = 'Stock: -';
      const q = inp.value.toLowerCase().trim();
      if (!q) { drop.style.display = 'none'; return; }
      const matches = (products || []).filter(p =>
        (p.name || '').toLowerCase().includes(q) || (p.barcode || '').toLowerCase().includes(q)
      ).slice(0, 15);
      drop.innerHTML = matches.length
        ? matches.map(p => `<div class="ext-pick" data-id="${p.id}" data-name="${Utils.escapeHtml(p.name)}" data-stock="${p.stock || 0}" style="padding:8px 12px; cursor:pointer; border-bottom:1px solid #f1f5f9;"><strong>${Utils.escapeHtml(p.name)}</strong> <span style="color:#64748b; font-size:0.78rem;">(Stock: ${p.stock || 0})</span></div>`).join('')
        : '<div style="padding:8px 12px; color:#64748b;">No matches</div>';
      drop.style.display = 'block';
      drop.querySelectorAll('.ext-pick').forEach(el => {
        el.addEventListener('click', () => {
          hid.value = el.dataset.id;
          inp.value = el.dataset.name;
          lvl.textContent = `Stock: ${el.dataset.stock}`;
          drop.style.display = 'none';
        });
      });
    });

    row.querySelector('.btn-remove-ext').addEventListener('click', () => row.remove());
    document.getElementById('extItemsRows').appendChild(row);
  };

  addRow();
  document.getElementById('btnAddExtRow').addEventListener('click', addRow);
  document.getElementById('btnCancelExtStock').addEventListener('click', close);

  document.getElementById('btnSubmitExtStock').addEventListener('click', async (e) => {
    const btn = e.target;
    const supplier_name = document.getElementById('extSupplierName').value.trim();
    const branch_id = parseInt(document.getElementById('extBranchId').value, 10);
    const notes = document.getElementById('extNotes').value.trim();
    const fileInput = document.getElementById('extDeliveryPdf');
    const file = fileInput?.files?.[0];

    if (!supplier_name) return Utils.toast('Enter supplier / manufacturer company name', 'warning');

    const items = [];
    for (const r of document.querySelectorAll('.ext-item-row')) {
      const product_id = r.querySelector('.ext-prod-id')?.value;
      const quantity = parseFloat(r.querySelector('.ext-qty-input')?.value || 0);
      if (product_id && quantity > 0) items.push({ product_id, quantity });
    }
    if (!items.length) return Utils.toast('Add at least one valid product and quantity', 'warning');

    let delivery_note_pdf_base64 = null;
    let delivery_note_filename = null;
    if (file) {
      delivery_note_filename = file.name;
      delivery_note_pdf_base64 = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
    }

    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    try {
      await DB._fetch('/api/products/receive-external-stock', {
        method: 'POST',
        body: JSON.stringify({ supplier_name, branch_id, notes, delivery_note_filename, delivery_note_pdf_base64, items })
      });
      close();
      Utils.toast('External stock received & saved with delivery note!', 'success');
      if (typeof Products !== 'undefined' && Products.loadData) Products.loadData();
    } catch (err) {
      Utils.toast(err.message, 'danger');
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-check-lg"></i> Save Stock Receipt';
    }
  });
};

window.Products = Products;