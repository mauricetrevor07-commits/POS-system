const ProductsInventory = {
  allProducts: [],
  filteredProducts: [],
  categories: [],

  render(products, categories) {
    this.allProducts = products;
    this.categories = categories;
    this.filteredProducts = products;
    this.populateCategoryFilter();
    this.applyFilters();
    this.attachFilters();
  },

  populateCategoryFilter() {
    const select = document.getElementById('prodCatFilter');
    if (!select) return;
    const currentVal = select.value || 'all';
    const names = new Set(this.categories.map(c => c.name));
    this.allProducts.forEach(p => {if (p.category) names.add(p.category); });

    select.innerHTML = '<option value="all">All Categories</option>' +
    Array.from(names).sort().map(n => `<option value="${Utils.escapeHtml(n)}">${Utils.escapeHtml(n)}</option>`).join(' ');
    select.value = currentVal;
  },

  attachFilters() {
    const filters = ['prodSearchInput', 'prodCatFilter', 'prodStockFilter'];
    filters.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        const newEl = el.cloneNode(true);
        el.parentNode.replaceChild(newEl, el);
        newEl.addEventListener('input', () => this.applyFilters());
        newEl.addEventListener('change', () => this.applyFilters());
      }
    });
  },

  formatAttributesSummary(attrs) {
    if (!attrs || typeof attrs !== 'object') return '';
    const entries = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
    if (!entries.length) return '';
    return entries.map(([, v]) => `${Utils.escapeHtml(String(v))}`).join(' &bull; ');
  },

  applyFilters() {
    const query = (document.getElementById('prodSearchInput')?.value || '').toLowerCase();
    const cat = document.getElementById('prodCatFilter')?.value || 'all';
    const stock = document.getElementById('prodStockFilter')?.value || 'all';

    this.filteredProducts = this.allProducts.filter(p => {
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

  this.renderTable();
},
  renderTable() {
    const badge = document.getElementById('prodCountBadge');
    if (badge) badge.textContent = `${(this.filteredProducts || []).length} of ${(this.allProducts || []).length} items`;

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
              <button class="btn btn-danger btn-sm" onclick="ProductsInventory.deleteProduct('${p.id}')"><i class="bi bi-trash"></i></button>
            </td>
          </tr>
        `;
      }).join('');
  },

  openModal(id = null) {
    const product = id ? (this.allProducts || []).find(p => String(p.id) === String(id)) : null;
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

    const renderAttrFields = (catName, existingAttrs = {}) => {
      const box = document.getElementById('dynamicAttributesContainer');
      const cat = this.categories.find(c => c.name.toLowerCase() === (catName || '').toLowerCase());
      const schema = cat?.attributes_schema || [];

      if (!schema.length) {
        box.innerHTML = '';
        box.style.display = 'none';
        return;
      }

      box.style.display = 'grid';
      box.innerHTML = schema.map(field => {
        const val = existingAttrs[field.key] ?? '';
        return `
        <div class="form-group" style="margin-bottom:0;">
        <label class="form-label" style="font-size:0.8rem;">${Utils.escapeHtml(field.label)}</label>
        <input type="${field.type === 'number' ? 'number' : 'text'}"
          step="any"
          class="form-control dynamic-attr-input"
          data-attr-key="${Utils.escapeHtml(field.key)}"
          value="${Utils.escapeHtml(String(val))}" />
        </div>
        `;
      }).join('');
    };

    const catSelect = document.getElementById('prodCategory');
    renderAttrFields(catSelect.value, product?.attributes || {});
    catSelect.addEventListener('change', () => renderAttrFields(catSelect.value, {}));

    document.getElementById('btnSaveProduct').addEventListener('click', async (e) => {
      const btn = e.target;
      btn.innerHTML = '<span class="spinner"></span> Saving...';
      btn.disabled = true;

      const category = document.getElementById('prodCategory').value;
      const attributes = {};
      const attrValues = [];
      document.querySelectorAll('.dynamic-attr-input').forEach(inp => {
        const key = inp.dataset.attrKey;
        const val = inp.value.trim();
        if (val !== '') {
          attributes[key] = inp.type === 'number' ? parseFloat(val) : val;
          attrValues.push(val);
        } 
      });

      let name = document.getElementById('prodName').value.trim();
      if (!name && attrValues.length) {
        name = `${category} (${attrValues.join(' / ')})`;
      }

      const data = {
        name,
        category,
        attributes,
        price: parseFloat(document.getElementById('prodPrice').value),
        wholesale_price: parseFloat(document.getElementById('prodWholesalePrice').value) || null,
        distributor_price: parseFloat(document.getElementById('prodDistributorPrice').value) || null,
        stock: parseFloat(document.getElementById('prodStock').value) || 0,
        barcode: document.getElementById('prodBarcode').value.trim()
      };

      if (!data.name || isNaN(data.price)) {
        Utils.toast('Product Name (or specs) and Retail Price are required', 'warning');
        btn.innerHTML = 'Save Product';
        btn.disabled = false;
        return;
      }

      try {
        if (product) {
          await DB._fetch(`/api/products/${product.id}`, { method: 'PUT', body: JSON.stringify(data) });
        } else {
          await DB._fetch('/api/products', { method: 'POST', body: JSON.stringify(data) });
        }
        document.querySelector('.modal-overlay').remove();
        Utils.toast('Product saved!', 'success');
        Products.loadData();
      } catch (err) {
        Utils.toast(err.message, 'danger');
        btn.innerHTML = 'Save Product';
        btn.disabled = false;
      }
    });
  },

  async deleteProduct(id) {
    if (!confirm('Are you sure you want to delete this product?')) return;
    try {
      await DB._fetch(`/api/products/${id}`, { method: 'DELETE' });
      Utils.toast('Product deleted', 'success');
      Products.loadData();
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },
};

window.ProductsInventory = ProductsInventory;