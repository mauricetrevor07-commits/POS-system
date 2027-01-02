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
          const tier = (c.customer_type || 'retailer').toLowerCase() === 'wholesaler' ? 'WHOLESALER' : 'RETAILER';
          return `<option value="${Utils.escapeHtml(c.id)}">${Utils.escapeHtml(c.name)} [${tier}]</option>`;
        }).join('');
    } catch (err) {
      console.error('Failed to load customers in POS:', err);
    }
  },

  getEffectivePrice(product) {
    if (!product) return 0;
    if (this.customPrices[product.id] !== undefined) {
      return parseFloat(this.customPrices[product.id]);
    }
    const customer = this.customers.find(c => c.id === this.selectedCustomer);
    const tier = (customer?.customer_type || 'retailer').toLowerCase();
    if (tier === 'wholesaler' && product.wholesale_price) {
      return parseFloat(product.wholesale_price);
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

    this.cart.forEach(item => {
      const prod = this.allProducts.find(p => p.id === item.productId);
      if (prod) {
        const effective = this.getEffectivePrice(prod);
        item.price = effective;
        item.basePrice = effective;
      }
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
      existing.basePrice = effectivePrice;
    } else {
      this.cart.push({
        productId: product.id,
        name: product.name,
        price: effectivePrice,
        basePrice: effectivePrice,
        min_price: product.min_price ?? null,
        max_price: product.max_price ?? null,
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

  getPriceBounds(item) {
    const base = parseFloat(item.basePrice ?? item.price ?? 0);
    const pct = parseFloat(localStorage.getItem('maxPriceVariancePct') || '15') / 100;
    const min = item.min_price !== undefined && item.min_price !== null
      ? parseFloat(item.min_price)
      : Math.round(base * (1 - pct) * 100) / 100;
    const max = item.max_price !== undefined && item.max_price !== null
      ? parseFloat(item.max_price)
      : Math.round(base * (1 + pct) * 100) / 100;
    return { min, max };
  },

  setPrice(index, rawValue) {
    const item = this.cart[index];
    if (!item) return;
    const entered = parseFloat(rawValue);
    if (isNaN(entered) || entered <= 0) return this.updateCartDisplay();

    const { min, max } = this.getPriceBounds(item);
    if (entered < min || entered > max) {
      Utils.toast(`Price must be between KES ${Utils.formatCurrency(min)} and KES ${Utils.formatCurrency(max)}.`, 'warning');
      item.price = Math.min(max, Math.max(min, entered));
    } else {
      item.price = Math.round(entered * 100) / 100;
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
      const { min, max } = this.getPriceBounds(item);
      const lineTotal = item.price * item.quantity;
      subtotal += lineTotal;
      return `
        <div class="cart-item" style="gap:6px;">
          <div class="cart-item-info" style="min-width:0; flex:1;">
            <span class="cart-item-title">${Utils.escapeHtml(item.name)}</span>
            <input type="number"
                   min="${min}"
                   max="${max}"
                   step="any"
                   value="${item.price}"
                   onchange="POS.setPrice(${idx}, this.value)"
                   onfocus="this.select()"
                   title="Allowed: KES ${Utils.formatCurrency(min)} - ${Utils.formatCurrency(max)}"
                   aria-label="Unit price for ${Utils.escapeHtml(item.name)}"
                   style="width:76px; padding:2px 5px; margin-top:2px; font-weight:600; font-size:0.8rem; border:1px solid var(--border); border-radius:4px; background:var(--bg-body); color:var(--text-main);" />
          </div>
          <input type="number"
                 min="0"
                 step="any"
                 value="${item.quantity}"
                 onchange="POS.setQty(${idx}, this.value)"
                 onfocus="this.select()"
                 aria-label="Quantity for ${Utils.escapeHtml(item.name)}"
                 style="width:54px; padding:4px 6px; text-align:center; font-weight:700; font-size:0.88rem; border:1px solid var(--border); border-radius:6px; background:var(--bg-body); color:var(--text-main);" />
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

  openCheckoutModal() {
  if (this.cart.length === 0) return Utils.toast('Cart is empty.', 'warning');

  const subtotal = this.cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const vatAmount = Math.round(subtotal * 0.16 * 100) / 100;
  const total = Math.round((subtotal + vatAmount) * 100) / 100;

  // Modal state
  let createdSale = null;      // populated after sale creation
  let pollInterval = null;     // cleared on success/failure/timeout
  let isSubmitting = false;    // guard against double-clicks

  const { close } = Utils.showModal({
    title: '<i class="bi bi-receipt-cutoff"></i> Submit Sales Order',
    content: `
      <div style="background:var(--bg-body); padding:12px 14px; border-radius:8px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <div style="font-size:0.8rem; color:var(--text-muted);">Order Total (Incl. 16% VAT)</div>
          <div style="font-size:0.85rem;">Sub: KES ${Utils.formatCurrency(subtotal)} + VAT: KES ${Utils.formatCurrency(vatAmount)}</div>
        </div>
        <div style="font-size:1.5rem; font-weight:800; color:var(--primary);">KES ${Utils.formatCurrency(total)}</div>
      </div>

      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Payment Method</label>
        <select id="modalPayMethod" class="form-control">
          <option value="cash">Cash (Pay at Cashier)</option>
          <option value="mobile_money">M-Pesa (STK Push)</option>
          <option value="split">Split Payment (Cash + M-Pesa)</option>
          <option value="credit">Credit (Approved Account)</option>
        </select>
      </div>

      <div id="splitAmountsBox" style="display:none; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Cash Portion (KES)</label>
          <input type="number" id="modalCashPortion" class="form-control" min="0" step="any" placeholder="0.00" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">M-Pesa Portion (KES)</label>
          <input type="number" id="modalMpesaPortion" class="form-control" min="0" step="any" placeholder="0.00" />
        </div>
      </div>

      <div id="mpesaPhoneSection" style="display:none; background:#f0fdf4; border:1px solid #bbf7d0; padding:10px 12px; border-radius:8px; margin-bottom:12px;">
        <label class="form-label" style="font-size:0.8rem; font-weight:700; color:#166534; margin-bottom:6px;">
          <i class="bi bi-phone"></i> Customer M-Pesa Phone
        </label>
        <input type="tel" id="stkPhoneInput" class="form-control" placeholder="07XX XXX XXX or 2547XXXXXXXX" />
        <div id="stkStatusMessage" style="font-size:0.78rem; color:#166534; margin-top:8px;"></div>
      </div>

      <p style="font-size:0.8rem; color:var(--text-muted); margin:0;">
        Submitting will print the <strong>Packing Slip</strong> &amp; <strong>Sales Order</strong> and send this order to <strong>Pending Orders</strong> for cashier payment confirmation.
      </p>
    `,
    footer: `
      <button class="btn btn-secondary" id="btnCancelOrderModal">Cancel</button>
      <button class="btn btn-primary" id="btnConfirmSubmitOrder">
        <i class="bi bi-printer"></i> Submit &amp; Print Order Slips
      </button>
    `
  });

  const methodSelect = document.getElementById('modalPayMethod');
  const splitBox = document.getElementById('splitAmountsBox');
  const mpesaBox = document.getElementById('mpesaPhoneSection');
  const cashInp = document.getElementById('modalCashPortion');
  const mpesaInp = document.getElementById('modalMpesaPortion');
  const phoneInp = document.getElementById('stkPhoneInput');
  const statusEl = document.getElementById('stkStatusMessage');
  const submitBtn = document.getElementById('btnConfirmSubmitOrder');

  const cleanup = () => {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  };

  // Cancel button — cleanup poller, close modal
  document.getElementById('btnCancelOrderModal').addEventListener('click', () => {
    if (isSubmitting) {
      if (!confirm('A sale is in progress. Close anyway? The sale will remain pending in Pending Orders.')) {
        return;
      }
    }
    cleanup();
    close();
  });

  methodSelect.addEventListener('change', () => {
    const m = methodSelect.value;
    splitBox.style.display = m === 'split' ? 'grid' : 'none';
    mpesaBox.style.display = (m === 'mobile_money' || m === 'split') ? 'block' : 'none';

    if (m === 'cash') {
      cashInp.value = total;
      mpesaInp.value = 0;
    } else if (m === 'mobile_money') {
      cashInp.value = 0;
      mpesaInp.value = total;
    } else if (m === 'split') {
      cashInp.value = '';
      mpesaInp.value = total;
    }
  });

  // Split — cash ↔ M-Pesa auto-calc
  cashInp.addEventListener('input', () => {
    const c = Math.min(total, Math.max(0, parseFloat(cashInp.value) || 0));
    mpesaInp.value = Math.max(0, Math.round((total - c) * 100) / 100);
  });
  mpesaInp.addEventListener('input', () => {
    const m = Math.min(total, Math.max(0, parseFloat(mpesaInp.value) || 0));
    cashInp.value = Math.max(0, Math.round((total - m) * 100) / 100);
  });

  // Helper: poll M-Pesa status every 3 seconds until confirmed / failed / timeout / modal closed
  function pollStatus(saleId, maxMs) {
    return new Promise((resolve) => {
      const startTime = Date.now();
      pollInterval = setInterval(async () => {
        // Modal closed by user → stop silently
        if (!document.getElementById('modalPayMethod')) {
          cleanup();
          resolve({ aborted: true });
          return;
        }
        // Timeout
        if (Date.now() - startTime > maxMs) {
          cleanup();
          resolve({ timeout: true });
          return;
        }
        try {
          const data = await DB._fetch(`/api/payments/mpesa-status/${saleId}`);
          if (data.confirmed) {
            cleanup();
            resolve({ confirmed: true, mpesa_receipt: data.mpesa_receipt });
          } else if (data.failed) {
            cleanup();
            resolve({ failed: true, desc: data.mpesa_result_desc || 'Payment failed' });
          }
          // Still pending — keep polling
        } catch (err) {
          // Transient error — keep polling (dashboard might be slow)
          console.warn('[stk poll] error:', err);
        }
      }, 3000);
    });
  }

  // Trigger STK push for an existing sale
  async function triggerStk(saleId, phone) {
    return DB._fetch('/api/payments/mpesa-stk', {
      method: 'POST',
      body: JSON.stringify({ sale_id: saleId, phone })
    });
  }

  // Main submit handler
  submitBtn.addEventListener('click', async () => {
    if (isSubmitting) return;
    isSubmitting = true;

    const method = methodSelect.value;
    const phone = phoneInp?.value.trim();

    // Validate phone for M-Pesa methods
    if (method === 'mobile_money' || method === 'split') {
      if (!phone) {
        isSubmitting = false;
        return Utils.toast('Enter the customer M-Pesa phone number', 'warning');
      }
    }

    const cash_amount = method === 'cash' ? total
      : method === 'mobile_money' ? 0
      : method === 'credit' ? 0
      : (parseFloat(cashInp.value) || 0);

    const mpesa_amount = method === 'mobile_money' ? total
      : method === 'split' ? (parseFloat(mpesaInp.value) || 0)
      : 0;

    if (method === 'split' && (cash_amount + mpesa_amount + 0.01) < total) {
      isSubmitting = false;
      return Utils.toast('Split amounts do not add up to the total.', 'warning');
    }

    const originalBtnHTML = submitBtn.innerHTML;
    submitBtn.disabled = true;

    try {
      // STEP 1: create sale (if not already created)
      if (!createdSale) {
        submitBtn.innerHTML = '<span class="spinner"></span> Creating order...';
        const idempotencyKey = (crypto.randomUUID && crypto.randomUUID()) ||
          Date.now().toString(36) + Math.random().toString(36).slice(2);

        createdSale = await DB._fetch('/api/sales', {
          method: 'POST',
          body: JSON.stringify({
            idempotency_key: idempotencyKey,
            items: this.cart.map(i => ({ productId: i.productId, quantity: i.quantity })),
            paymentMethod: method,
            cash_amount,
            mpesa_amount,
            customer_id: this.selectedCustomer || null
          })
        });

        // If the sale already existed (idempotent retry) and it's not ours, treat as fresh — but the
        // response shape from /api/sales on idempotent hit is `{ success, message, id }`, not a full
        // sale object. That path only fires on double-click, which isSubmitting guards against.
      }

      // STEP 2: for M-Pesa payments, trigger STK and poll
      if (method === 'mobile_money' || (method === 'split' && mpesa_amount > 0)) {
        submitBtn.innerHTML = '<span class="spinner"></span> Sending M-Pesa prompt...';
        statusEl.textContent = 'Sending prompt to ' + phone + '...';

        let stk;
        try {
          stk = await triggerStk(createdSale.id, phone);
        } catch (stkErr) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHTML;
          statusEl.textContent = `Failed to send prompt: ${stkErr.message}`;
          Utils.toast(`M-Pesa prompt failed: ${stkErr.message}`, 'danger');
          isSubmitting = false;
          return;
        }

        submitBtn.innerHTML = '<span class="spinner"></span> Waiting for PIN...';
        statusEl.textContent = 'Prompt sent. Ask the customer to enter their M-Pesa PIN.';

        const result = await pollStatus(createdSale.id, 90000);

        if (result.aborted) {
          // User closed modal — sale is in Pending Orders, done
          isSubmitting = false;
          return;
        }

        if (result.confirmed) {
          cleanup();
          close();
          this.cart = [];
          this.updateCartDisplay();
          Utils.toast(`M-Pesa received. Receipt: ${result.mpesa_receipt}. Order sent to Pending Orders for approval.`, 'success');
          PrintDocs.printOrderSlips(createdSale);
          isSubmitting = false;
          return;
        }

        if (result.failed) {
          statusEl.textContent = `Failed: ${result.desc}. You can retry or cancel.`;
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Retry M-Pesa Prompt';
          Utils.toast(`M-Pesa failed: ${result.desc}`, 'warning');
          isSubmitting = false;
          return;
        }

        if (result.timeout) {
          statusEl.textContent = 'Prompt timed out. The customer may not have received or entered the PIN. You can retry or cancel.';
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Retry M-Pesa Prompt';
          Utils.toast('M-Pesa prompt timed out. Retry if the customer still wants to pay.', 'warning');
          isSubmitting = false;
          return;
        }
      } else {
        // Cash or credit — sale is done, no STK needed
        cleanup();
        close();
        this.cart = [];
        this.updateCartDisplay();
        Utils.toast(`Order #${createdSale.id.slice(0, 8).toUpperCase()} sent to Cashier!`, 'success');
        PrintDocs.printOrderSlips(createdSale);
        isSubmitting = false;
        return;
      }
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalBtnHTML;
      Utils.toast(err.message || 'Failed to submit order', 'danger');
      isSubmitting = false;
    }
  });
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