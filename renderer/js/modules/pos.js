const POS = {
  cart: [],
  selectedCustomer: null,
  customPrices: {},
  products: [],
  allProducts: [],
  customers: [],
  vatRate: 0.16,

  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading Terminal...</div>';

    try {
      const response = await fetch('templates/pos.html');
      if (!response.ok) throw new Error('pos.html template not found');

      container.innerHTML = await response.text();
      this.attachEvents();

      await Promise.all([
        this.loadProducts(),
        this.loadCustomers()
      ]);
      this.updateCartDisplay();
    } catch (error) {
      console.error(error);
      container.innerHTML = `<p style="color:red; padding:20px;">Failed to load POS: ${error.message}</p>`;
    }
  },

  attachEvents() {
    document.getElementById('posCategoryBar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      document.querySelectorAll('#posCategoryBar button').forEach(b => {
        b.classList.remove('btn-primary');
        b.classList.add('btn-outline');
      });
      btn.classList.remove('btn-outline');
      btn.classList.add('btn-primary');
      this.filterProducts(btn.dataset.category, document.getElementById('searchProducts')?.value || '');
    });

    document.getElementById('searchProducts')?.addEventListener('input', (e) => {
      const activeCat = document.querySelector('#posCategoryBar .btn-primary')?.dataset.category || 'all';
      this.filterProducts(activeCat, e.target.value);
    });

    document.getElementById('customerSelect')?.addEventListener('change', (e) => {
      this.onCustomerChange(e.target.value);
    });

    document.getElementById('btnOpenCheckoutModal')?.addEventListener('click', () => this.openCheckoutModal());

    document.getElementById('btnClearCart')?.addEventListener('click', () => {
      this.cart = [];
      this.updateCartDisplay();
    });
  },

  async loadCustomers() {
    const select = document.getElementById('customerSelect');
    if (!select) return;
    try {
      const list = await DB._fetch('/api/customers');
      this.customers = Array.isArray(list) ? list : [];

      select.innerHTML = '<option value="">Walk-in Customer [RETAIL]</option>' +
        this.customers.map(c => {
          const tier = (c.customer_type || 'retailer').toUpperCase();
          return `<option value="${Utils.escapeHtml(c.id)}">${Utils.escapeHtml(c.name)} [${tier}]</option>`;
        }).join('');
    } catch (err) {
      console.error('Failed to load customers in POS:', err);
    }
  },

  getEffectivePrice(product) {
    if (!product) return 0;
    // 1. Check customer-specific negotiated price first
    if (this.customPrices[product.id] !== undefined) {
      return parseFloat(this.customPrices[product.id]);
    }
    // 2. Check customer tier (wholesaler / distributor)
    const customer = this.customers.find(c => c.id === this.selectedCustomer);
    const tier = (customer?.customer_type || 'retailer').toLowerCase();
    if (tier === 'wholesaler' && product.wholesale_price) {
      return parseFloat(product.wholesale_price);
    }
    if (tier === 'distributor' && product.distributor_price) {
      return parseFloat(product.distributor_price);
    }
    return parseFloat(product.price || 0);
  },

  async onCustomerChange(customerId) {
    this.selectedCustomer = customerId || null;
    this.customPrices = {};

    if (this.selectedCustomer) {
      try {
        const prices = await DB._fetch(`/api/customers/customer-prices/${this.selectedCustomer}`);
        (prices || []).forEach(p => {
          this.customPrices[p.product_id] = parseFloat(p.custom_price);
        });
      } catch (_) {}
    }

    // Re-price existing cart items & product cards for the newly selected customer
    this.cart.forEach(item => {
      const prod = this.allProducts.find(p => p.id === item.productId);
      if (prod) item.price = this.getEffectivePrice(prod);
    });
    this.renderProductGrid(this.products);
    this.updateCartDisplay();
  },

  async loadProducts(category = 'all', search = '') {
    const grid = document.getElementById('productGrid');
    if (!grid) return;

    try {
      const response = await DB._fetch('/api/products');
      this.allProducts = Array.isArray(response) ? response : [];
      this.filterProducts(category, search);
    } catch (err) {
      grid.innerHTML = `<p style="color:red;">Failed to load products.</p>`;
    }
  },

  filterProducts(category = 'all', search = '') {
    let filtered = [...this.allProducts];
    const q = (search || '').toLowerCase().trim();

    if (category && category !== 'all') {
      filtered = filtered.filter(p => (p.category || '').toLowerCase().includes(category.toLowerCase()));
    }
    if (q) {
      filtered = filtered.filter(p =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    }

    this.products = filtered;
    this.renderProductGrid(filtered);
  },

  renderProductGrid(products) {
    const grid = document.getElementById('productGrid');
    if (!grid) return;
    if (products.length === 0) {
      grid.innerHTML = '<p style="text-align:center; color:var(--text-muted);">No products found.</p>';
      return;
    }

    grid.innerHTML = `<div class="product-grid">${products.map(p => {
      const displayPrice = this.getEffectivePrice(p);
      return `
        <div class="product-card" onclick="POS.addToCart('${p.id}')">
          <h4>${Utils.escapeHtml(p.name)}</h4>
          <span class="price">KES ${Utils.formatCurrency(displayPrice)}</span>
          <span class="stock">Stock: ${p.stock || 0}</span>
          <button type="button" class="btn btn-primary btn-block" style="margin-top:10px;" ${p.stock <= 0 ? 'disabled' : ''}>
            Add to Order
          </button>
        </div>
      `;
    }).join('')}</div>`;
  },

  addToCart(productId) {
    const product = this.allProducts.find(p => p.id == productId);
    if (!product || (product.stock || 0) <= 0) return;

    const effectivePrice = this.getEffectivePrice(product);
    const existing = this.cart.find(item => item.productId === productId);
    if (existing) {
      existing.quantity += 1;
      existing.price = effectivePrice;
    } else {
      this.cart.push({
        productId: product.id,
        name: product.name,
        price: effectivePrice,
        quantity: 1
      });
    }
    this.updateCartDisplay();
  },

  setQty(index, rawValue) {
    if (!this.cart[index]) return;
    const qty = parseFloat(rawValue);
    if (isNaN(qty) || qty <= 0) {
      this.cart.splice(index, 1);
    } else {
      this.cart[index].quantity = qty;
    }
    this.updateCartDisplay();
  },

  removeFromCart(index) {
    this.cart.splice(index, 1);
    this.updateCartDisplay();
  },

  updateCartDisplay() {
    const cartItems = document.getElementById('cartItems');
    const totalEl = document.getElementById('cartTotal');
    const subEl = document.getElementById('cartSubtotal');
    const vatEl = document.getElementById('cartVatAmount');
    const countEl = document.getElementById('cartItemCount');
    if (!cartItems || !totalEl) return;

    const totalItems = this.cart.reduce((sum, item) => sum + item.quantity, 0);
    if (countEl) countEl.textContent = totalItems;

    // VAT is always automatic (16%)
    this.vatRate = 0.16;

    if (this.cart.length === 0) {
      cartItems.innerHTML = '<p style="text-align:center; color:var(--text-muted); margin-top:20px;">Cart is empty.</p>';
      if (subEl) subEl.textContent = 'KES 0.00';
      if (vatEl) vatEl.textContent = 'KES 0.00';
      totalEl.textContent = 'KES 0.00';
      return;
    }

    let subtotal = 0;
    cartItems.innerHTML = this.cart.map((item, idx) => {
      const lineTotal = item.price * item.quantity;
      subtotal += lineTotal;
      return `
        <div class="cart-item">
          <div class="cart-item-info">
            <span class="cart-item-title">${Utils.escapeHtml(item.name)}</span>
            <span class="cart-item-qty">@ KES ${Utils.formatCurrency(item.price)}</span>
          </div>
          <input type="number"
                 min="0"
                 step="any"
                 value="${item.quantity}"
                 onchange="POS.setQty(${idx}, this.value)"
                 onfocus="this.select()"
                 aria-label="Quantity for ${Utils.escapeHtml(item.name)}"
                 style="width:58px; padding:4px 6px; text-align:center; font-weight:700; font-size:0.88rem; border:1px solid var(--border); border-radius:6px; background:var(--bg-body); color:var(--text-main);" />
          <span class="cart-item-price">KES ${Utils.formatCurrency(lineTotal)}</span>
          <button type="button" class="btn btn-danger btn-sm" onclick="POS.removeFromCart(${idx})" style="padding:2px 6px;">&times;</button>
        </div>
      `;
    }).join('');

    const vatAmount = Math.round(subtotal * this.vatRate * 100) / 100;
    const total = Math.round((subtotal + vatAmount) * 100) / 100;

    if (subEl) subEl.textContent = `KES ${Utils.formatCurrency(subtotal)}`;
    if (vatEl) vatEl.textContent = `KES ${Utils.formatCurrency(vatAmount)}`;
    totalEl.textContent = `KES ${Utils.formatCurrency(total)}`;

    const mobileCount = document.getElementById('mobileCartCount');
    const mobileTotal = document.getElementById('mobileCartTotal');
    if (mobileCount && mobileTotal) {
      mobileCount.textContent = totalItems;
      mobileTotal.textContent = `KES ${Utils.formatCurrency(total)}`;
      if (totalItems === 0) document.querySelector('.pos-cart')?.classList.remove('open');
    }
  },

  toggleMobileCart() {
    const cart = document.querySelector('.pos-cart');
    if (cart) {
      cart.classList.toggle('open');
      document.body.classList.toggle('cart-is-open');
    }
  }
};

window.POS = POS;