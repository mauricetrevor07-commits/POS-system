const ProductsMatrix = {
  products: [],
  matrixCategory: 'all',
  categories: [],

  render(products, categories) {
    this.products = products;
    this.categories = categories;
    this.renderMatrixView();
  },

  renderMatrixView() {
    const container = document.getElementById('matrixViewContainer');
    if (!container) return;

    const names = new Set(this.categories.map(c => c.name));
    this.products.forEach(p => { if (p.category) names.add(p.category); });

    const catButtons = ['all', ...Array.from(names).sort()].map(c => {
      const active = this.matrixCategory.toLowerCase() === c.toLowerCase();
      const label = c === 'all' ? 'All Categories' : Utils.escapeHtml(c);
      return `<button class="btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}" onclick="ProductsMatrix.setMatrixCategory('${Utils.escapeHtml(c)}')">${label}</button>`;
    }).join('');

    const formatAttrs = (attrs) => {
      if (!attrs || typeof attrs !== 'object') return '';
      const entries = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
      return entries.map(([, v]) => `${Utils.escapeHtml(String(v))}`).join(' &bull; ');
    };

    container.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-body" style="padding:14px 20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">${catButtons}</div>
          <div style="display:flex; gap:10px;">
            <button class="btn btn-sm btn-outline" onclick="ProductsMatrix.bulkApplyCategoryDiscount(10, 20)">Set All -10%/ -20%</button>
            <button class="btn btn-sm btn-success" onclick="ProductsMatrix.saveCategoricalPricesMatrix()">Save Matrix</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-body" style="padding:0; overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Product & Specs</th>
                <th>Category</th>
                <th>Retailer Price</th>
                <th>Wholesaler Price</th>
                <th>Distributor Price</th>
              </tr>
            </thead>
            <tbody>
              ${this.products.filter(p => this.matrixCategory === 'all' || (p.category || '').toLowerCase() === this.matrixCategory.toLowerCase()).map(p => {
                const specs = formatAttrs(p.attributes);
                return `
                  <tr data-prod-id="${p.id}">
                    <td>
                      <strong>${Utils.escapeHtml(p.name)}</strong>
                      ${specs ? `<div style="font-size:0.75rem; color:var(--text-muted);">${specs}</div>` : ''}
                    </td>
                    <td><span class="badge badge-neutral">${Utils.escapeHtml(p.category || 'General')}</span></td>
                    <td><input type="number" class="form-control matrix-retail" value="${p.price}" style="width:110px;" /></td>
                    <td><input type="number" class="form-control matrix-ws" value="${p.wholesale_price || ''}" placeholder="${p.price}" style="width:110px; color:#0284c7;" /></td>
                    <td><input type="number" class="form-control matrix-dist" value="${p.distributor_price || ''}" placeholder="${p.price}" style="width:110px; color:#7c3aed;" /></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  setMatrixCategory(cat) {
    this.matrixCategory = cat;
    this.renderMatrixView();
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
      Products.loadData();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  }
};

window.ProductsMatrix = ProductsMatrix;