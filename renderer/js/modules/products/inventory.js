const ProductsInventory = {
  allProducts: [],
  filteredProducts: [],

  render(products, categories) {
    this.allProducts = products;
    this.filteredProducts = products;
    this.attachFilters(categories);
    this.renderTable();
  },

  attachFilters(categories) {
    const select = document.getElementById('prodCatFilter');
    if (select) {
        select.innerHTML = '<option value="all">All Categories</option>' +
            categories.map(c => `<option value="${Utils.escapeHtml(c.name)}">${Utils.escapeHtml(c.name)}</option>`).join('');

            select.addEventListener('change', () => this.applyFilters());
            document.getElementById('prodSearchInput')?.addEventListener('input', () => this.applyFilters());
    }
  },

  applyFilters() {
    const query = (document.getElementById('prodSearchInput')?.value || '').toLowerCase();
    const cat = document.getElementById('prodCatFilter')?.value || 'all';
    const stock = document.getElementById('prodStockFilter')?.value || 'all';

    const safeProducts = Array.isArray(this.products) ? this.products : [];

    this.filteredProducts = safeProducts.filter(p => {
      const pCat = p.category || '';
      const pName = (p.name || '').toLowerCase();
      
      if (cat !== 'all' && pCat.toLowerCase() !== cat.toLowerCase()) return false;

      const s = parseFloat(p.stock || 0);
      if (stock === 'in_stock' && s <= 0) return false;
      if (stock === 'low_stock' && (s > 10 || s <= 0)) return false;
      if (stock === 'out_of_stock' && s > 0) return false;

      if (query) {
        const barcode = (p.barcode || '').toLowerCase();
        const attrStr = JSON.stringify(p.attributes || {}).toLowerCase();
        if (!pName.includes(query) && !pCat.includes(query) && !barcode.includes(query) && !attrStr.includes(query)) {
          return false;
      }
    }
      return true;
  });

  this.renderInventoryTable();
},

  renderInventoryTable() {
    const badge = document.getElementById('prodCountBadge');
    if (badge) badge.textContent = `${this.filteredProducts.length} of ${this.products.length} items`;

    const tbody = document.getElementById('productListBody');
    if (!tbody) return;


    if (this.filteredProducts.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="padding:24px; color:var(--text-muted);">No products found.</td></tr>';
      return;
    }

      tbody.innerHTML = this.filteredProducts.map(p => {
        const isLow = p.stock <= 5;
        const isOut = p.stock <= 0;
        const specs = this.formatAttributesSummary(p.attributes);
        
        return `
          <tr>
            <td>
              <strong>${Utils.escapeHtml(p.name)}</strong>
              ${specs ? `<div style="font-size:0.78rem; color:#0284c7;">${specs}</div>` : ''}
              ${p.barcode ? `<div style="font-size:0.75rem; color:var(--text-muted);">Barcode: ${Utils.escapeHtml(p.barcode)}</div>` : ''}
            </td>
            <td><span class="badge badge-neutral">${Utils.escapeHtml(p.category || 'General')}</span></td>
            <td style="font-weight:600;">KES ${Utils.formatCurrency(p.price)}</td>
            <td style="color:#0284c7;">${p.wholesale_price ? `KES ${Utils.formatCurrency(p.wholesale_price)}` : '-'}</td>
            <td style="color:#7c3aed;">${p.distributor_price ? `KES ${Utils.formatCurrency(p.distributor_price)}` : '-'}</td>
            <td>
              <span class="badge ${isOut ? 'badge-danger' : isLow ? 'badge-warning' : 'badge-success'}">
                ${p.stock} units
              </span>
            </td>
            <td class="text-right">
              <button class="btn btn-secondary btn-sm" onclick="Products.openModal('${p.id}')"><i class="bi bi-pencil"></i></button>
              <button class="btn btn-danger btn-sm" onclick="Products.deleteProduct('${p.id}')"><i class="bi bi-trash"></i></button>
            </td>
          </tr>
        `;
      }).join('');
  },

  openModal(id = null) {
    const product = id ? this.products.find(p => p.id === id) : null;
    const catNames = new Set(this.categories.map(c => c.name));
    if (product?.category) catNames.add(product.category);
    catNames.add('General');

    const catOptions = Array.from(catNames).sort().map(name =>
      `<option value="${Utils.escapeHtml(name)}" ${product?.category === name ? 'selected' : ''}>${Utils.escapeHtml(name)}</option>`
    ).join('');
    
    Utils.showModal({
      title: product ? 'Edit Product' : 'Add New Product',
      content: `
        <input type="hidden" id="productId" value="${product ? product.id : ''}" />
        <div class="form-group">
        <label class="form-label">Category</label>
        <select id="prodCategory" class="form-control">${catOptions}</select>
        </div>

        <div id="dynamicAttributesContainer" style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;"></div>

        <div class="form-group">
          <label class="form-label">Product Name * <small style="color:var(--text-muted);">(leave blank to auto-build from specs)</small></label>
          <input type="text" id="prodName" class="form-control" value="${product ? Utils.escapeHtml(product.name) : ''}" placeholder="e.g. Pipe 20mm 0.5 in PN8 SDR21" />
        </div>
      
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-bottom:12px;">
          <div class="form-group">
            <label class="form-label" style="color:var(--text-main);">Retail Price *</label>
            <input type="number" id="prodPrice" class="form-control" value="${product?.price || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label" style="color:#0284c7;">Wholesale Price</label>
            <input type="number" id="prodWholesalePrice" class="form-control" value="${product?.wholesale_price || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label" style="color:#7c3aed;">Distributor Price</label>
            <input type="number" id="prodDistributorPrice" class="form-control" value="${product?.distributor_price || ''}" />
          </div>
        </div>
        <div style="display:flex; gap:12px;">
          <div class="form-group" style="flex:1;">
            <label class="form-label">Current Stock</label>
            <input type="number" id="prodStock" class="form-control" value="${product?.stock || 0}" />
          </div>
          <div class="form-group" style="flex:1;">
            <label class="form-label">Barcode (Optional)</label>
            <input type="text" id="prodBarcode" class="form-control" value="${product?.barcode || ''}" />
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">Cancel</button>
        <button class="btn btn-primary" id="btnSaveProduct">Save Product</button>
      `
    });
  },
}