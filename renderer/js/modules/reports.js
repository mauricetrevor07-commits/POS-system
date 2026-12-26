/**
 * Reports Module
 * Summary-first landing view with expandable sections + live transaction search dropdown.
 */
const Reports = {
  currentReportData: null,
  allSales: [],
  activeView: 'summary', // 'summary' | 'transactions' | 'goods_sold' | 'stock_remaining'
  currentFilterRange: { from: '', to: '' },

  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = `
      <div class="toolbar no-print" style="flex-wrap:wrap; gap:12px;">
        <h2><i class="bi bi-bar-chart-line"></i> Reports &amp; Analytics</h2>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <input type="date" id="reportFrom" class="form-control" style="width:auto;" />
          <input type="date" id="reportTo" class="form-control" style="width:auto;" />
          <button type="button" id="btnRangeToday" class="btn btn-outline btn-sm">Today</button>
          <button type="button" id="btnRangeMonth" class="btn btn-outline btn-sm">This Month</button>
          <button type="button" id="btnRangeAll" class="btn btn-outline btn-sm">All Time</button>
          <button type="button" id="btnGenerateReport" class="btn btn-primary btn-sm">
            <i class="bi bi-arrow-clockwise"></i> Apply
          </button>
          <button type="button" id="downloadPdfBtn" class="btn btn-outline btn-sm">
            <i class="bi bi-file-earmark-pdf"></i> PDF
          </button>
        </div>
      </div>

      <!-- Live Transaction Search Bar with Autocomplete Dropdown -->
      <div class="no-print" style="position:relative; margin-bottom:18px; max-width:560px;">
        <div style="position:relative;">
          <i class="bi bi-search" style="position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--text-muted);"></i>
          <input
            type="text"
            id="reportTxSearch"
            class="form-control"
            placeholder="Search transaction by Order #, customer, item, payment method, or M-Pesa ref..."
            autocomplete="off"
            style="padding-left:36px;"
          />
        </div>
        <div id="reportTxSuggestions" style="
          display:none;
          position:absolute;
          top:100%;
          left:0;
          right:0;
          z-index:50;
          background:var(--bg-card, #fff);
          border:1px solid var(--border, #e2e8f0);
          border-radius:8px;
          box-shadow:0 10px 25px rgba(0,0,0,0.12);
          margin-top:4px;
          max-height:300px;
          overflow-y:auto;
        "></div>
      </div>

      <!-- Error Banner -->
      <div id="reportErrorBox" style="display:none; color:#991b1b; padding:12px 16px; background:#fef2f2; border:1px solid #f87171; border-radius:8px; margin-bottom:14px;"></div>

      <!-- View Switcher Pills -->
      <div class="no-print" id="reportNavPills" style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:18px;">
        <button type="button" class="btn btn-sm btn-primary" data-view="summary">Summary</button>
        <button type="button" class="btn btn-sm btn-outline" data-view="transactions">Transactions</button>
        <button type="button" class="btn btn-sm btn-outline" data-view="goods_sold">Goods Sold</button>
        <button type="button" class="btn btn-sm btn-outline" data-view="stock_remaining">Stock Remaining</button>
      </div>

      <!-- Printable / Dynamic Body -->
      <div id="printableReportSection">
        <div id="reportViewContent">
          <div class="loading-spinner" style="margin:40px auto;"></div>
        </div>
      </div>
    `;

    this.setDefaultDates();
    this.attachEvents();
    await this.generate();
  },

  setDefaultDates() {
    const today = new Date().toISOString().slice(0, 10);
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const fromInput = document.getElementById('reportFrom');
    const toInput = document.getElementById('reportTo');
    if (fromInput) fromInput.value = startOfMonth;
    if (toInput) toInput.value = today;
  },

  attachEvents() {
    document.getElementById('btnRangeToday')?.addEventListener('click', () => this.setRange('today'));
    document.getElementById('btnRangeMonth')?.addEventListener('click', () => this.setRange('this_month'));
    document.getElementById('btnRangeAll')?.addEventListener('click', () => this.setRange('all'));
    document.getElementById('btnGenerateReport')?.addEventListener('click', () => this.generate());
    document.getElementById('downloadPdfBtn')?.addEventListener('click', () => this.downloadPDF());

    // View Switcher Pills
    document.getElementById('reportNavPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn) return;
      this.setActiveView(btn.dataset.view);
    });

    // Live Transaction Search Dropdown
    const searchInput = document.getElementById('reportTxSearch');
    const dropdown = document.getElementById('reportTxSuggestions');

    searchInput?.addEventListener('input', () => {
      this.renderSearchSuggestions(searchInput.value.trim());
    });

    searchInput?.addEventListener('focus', () => {
      if (searchInput.value.trim()) this.renderSearchSuggestions(searchInput.value.trim());
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
      if (!searchInput?.contains(e.target) && !dropdown?.contains(e.target)) {
        if (dropdown) dropdown.style.display = 'none';
      }
    });
  },

  setRange(preset) {
    const today = new Date().toISOString().slice(0, 10);
    const fromInput = document.getElementById('reportFrom');
    const toInput = document.getElementById('reportTo');
    if (preset === 'today') {
      fromInput.value = today;
      toInput.value = today;
    } else if (preset === 'this_month') {
      fromInput.value = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
      toInput.value = today;
    } else {
      fromInput.value = '';
      toInput.value = '';
    }
    this.generate();
  },

  setActiveView(view) {
    this.activeView = view;
    document.querySelectorAll('#reportNavPills button[data-view]').forEach(btn => {
      btn.className = btn.dataset.view === view ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';
    });
    this.renderCurrentView();
  },

  async generate() {
    const from = document.getElementById('reportFrom')?.value || '';
    const to = document.getElementById('reportTo')?.value || '';
    const params = new URLSearchParams();
    if (from) params.append('from', from);
    if (to) params.append('to', to);

    const errBox = document.getElementById('reportErrorBox');
    if (errBox) errBox.style.display = 'none';

    try {
      const [summary, sales] = await Promise.all([
        DB._fetch(`/api/reports/sales-summary?${params.toString()}`),
        DB._fetch('/api/sales')
      ]);

      this.currentReportData = summary || {};
      this.allSales = Array.isArray(sales) ? sales : [];
      this.currentFilterRange = { from, to };

      this.renderCurrentView();
    } catch (e) {
      console.error('Failed to generate report:', e);
      if (errBox) {
        errBox.textContent = `Failed to load reports: ${e.message}`;
        errBox.style.display = 'block';
      }
    }
  },

  getFilteredSales() {
    const { from, to } = this.currentFilterRange;
    return this.allSales.filter(s => {
      const d = (s.timestamp || '').slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });
  },

  renderCurrentView() {
    const target = document.getElementById('reportViewContent');
    if (!target || !this.currentReportData) return;

    if (this.activeView === 'summary') {
      this.renderSummaryView(target);
    } else if (this.activeView === 'transactions') {
      this.renderTransactionsView(target);
    } else if (this.activeView === 'goods_sold') {
      this.renderGoodsSoldView(target);
    } else if (this.activeView === 'stock_remaining') {
      this.renderStockRemainingView(target);
    }
  },

  renderSummaryView(container) {
    const data = this.currentReportData;
    const totalRevenue = parseFloat(data.total_amount || 0);
    const totalSales = parseInt(data.total_sales || this.getFilteredSales().length || 0, 10);
    const productsSold = data.products_sold || [];
    const totalUnitsSold = productsSold.reduce((sum, p) => sum + parseFloat(p.quantity_sold || 0), 0);
    const stockRemaining = data.stock_remaining || [];
    const totalStockValue = stockRemaining.reduce((sum, s) => sum + parseFloat(s.stock || 0) * parseFloat(s.price || 0), 0);
    const lowStockCount = stockRemaining.filter(s => parseFloat(s.stock || 0) <= 10).length;

    const cardStyle = `
      cursor:pointer;
      transition:transform 0.12s ease, box-shadow 0.12s ease;
      border:1px solid var(--border, #e2e8f0);
      border-radius:10px;
      padding:18px 20px;
      background:var(--bg-card, #fff);
    `;

    container.innerHTML = `
      <p class="text-muted" style="margin-bottom:14px; font-size:0.9rem;">
        Click any summary card below to expand its full breakdown.
      </p>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:16px;">
        <div class="report-summary-card" data-open-view="transactions" style="${cardStyle}">
          <div style="font-size:0.8rem; color:var(--text-muted); text-transform:uppercase; font-weight:600;">Total Revenue</div>
          <div style="font-size:1.6rem; font-weight:800; color:var(--primary); margin:6px 0;">KES ${Utils.formatCurrency(totalRevenue)}</div>
          <div style="font-size:0.82rem; color:var(--text-muted);">View transactions &rarr;</div>
        </div>

        <div class="report-summary-card" data-open-view="transactions" style="${cardStyle}">
          <div style="font-size:0.8rem; color:var(--text-muted); text-transform:uppercase; font-weight:600;">Transactions</div>
          <div style="font-size:1.6rem; font-weight:800; color:#0f172a; margin:6px 0;">${totalSales} Orders</div>
          <div style="font-size:0.82rem; color:var(--text-muted);">Open transaction list &rarr;</div>
        </div>

        <div class="report-summary-card" data-open-view="goods_sold" style="${cardStyle}">
          <div style="font-size:0.8rem; color:var(--text-muted); text-transform:uppercase; font-weight:600;">Goods Sold</div>
          <div style="font-size:1.6rem; font-weight:800; color:#166534; margin:6px 0;">${totalUnitsSold} Units</div>
          <div style="font-size:0.82rem; color:var(--text-muted);">${productsSold.length} product line(s) &rarr;</div>
        </div>

        <div class="report-summary-card" data-open-view="stock_remaining" style="${cardStyle}">
          <div style="font-size:0.8rem; color:var(--text-muted); text-transform:uppercase; font-weight:600;">Stock Remaining</div>
          <div style="font-size:1.6rem; font-weight:800; color:#0284c7; margin:6px 0;">KES ${Utils.formatCurrency(totalStockValue)}</div>
          <div style="font-size:0.82rem; color:${lowStockCount > 0 ? '#dc2626' : 'var(--text-muted)'};">
            ${stockRemaining.length} SKUs ${lowStockCount > 0 ? `(${lowStockCount} low)` : ''} &rarr;
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('.report-summary-card').forEach(card => {
      card.addEventListener('click', () => this.setActiveView(card.dataset.openView));
    });
  },

  renderTransactionsView(container) {
    const sales = this.getFilteredSales();
    container.innerHTML = `
      <div class="card">
        <div class="card-header flex-between">
          <strong>Transactions (${sales.length})</strong>
          <button type="button" class="btn btn-sm btn-outline" onclick="Reports.setActiveView('summary')">&larr; Summary</button>
        </div>
        <div class="card-body" style="padding:0; overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Order #</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Method</th>
                <th>Ref</th>
                <th>Status</th>
                <th class="text-right">Total (KES)</th>
                <th class="text-right no-print">Action</th>
              </tr>
            </thead>
            <tbody>
              ${sales.length === 0 ? '<tr><td colspan="8" class="text-center" style="padding:20px; color:#64748b;">No transactions found for this period.</td></tr>' : ''}
              ${sales.map(s => `
                <tr>
                  <td><strong>#${(s.id || '').slice(0, 8).toUpperCase()}</strong></td>
                  <td>${s.timestamp ? new Date(s.timestamp).toLocaleString() : '-'}</td>
                  <td>${Utils.escapeHtml(s.customer_name || 'Walk-in Customer')}</td>
                  <td>${Utils.escapeHtml((s.paymentmethod || s.paymentMethod || 'cash').toUpperCase())}</td>
                  <td>${Utils.escapeHtml(s.payment_reference || '-')}</td>
                  <td><span class="badge ${s.payment_status === 'approved' ? 'badge-success' : s.payment_status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${Utils.escapeHtml((s.payment_status || 'pending').replace('_', ' ').toUpperCase())}</span></td>
                  <td class="text-right"><strong>KES ${Utils.formatCurrency(s.total || 0)}</strong></td>
                  <td class="text-right no-print">
                    <button type="button" class="btn btn-sm btn-outline btn-view-tx" data-id="${s.id}">View</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll('.btn-view-tx').forEach(btn => {
      btn.addEventListener('click', () => {
        const sale = this.allSales.find(s => s.id === btn.dataset.id);
        if (sale) this.openTransactionModal(sale);
      });
    });
  },

  renderGoodsSoldView(container) {
    const products = this.currentReportData?.products_sold || [];
    container.innerHTML = `
      <div class="card">
        <div class="card-header flex-between">
          <strong>Goods Sold (${products.length} lines)</strong>
          <button type="button" class="btn btn-sm btn-outline" onclick="Reports.setActiveView('summary')">&larr; Summary</button>
        </div>
        <div class="card-body" style="padding:0; overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Product</th>
                <th>Category</th>
                <th class="text-center">Qty Sold</th>
                <th class="text-right">Avg Price</th>
                <th class="text-right">Revenue (KES)</th>
              </tr>
            </thead>
            <tbody>
              ${products.length === 0 ? '<tr><td colspan="6" class="text-center" style="padding:20px; color:#64748b;">No products sold during this period.</td></tr>' : ''}
              ${products.map((p, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong>${Utils.escapeHtml(p.productname || 'Item')}</strong></td>
                  <td>${Utils.escapeHtml(p.category || 'General')}</td>
                  <td class="text-center">${p.quantity_sold}</td>
                  <td class="text-right">KES ${Utils.formatCurrency(p.avg_price || 0)}</td>
                  <td class="text-right"><strong>KES ${Utils.formatCurrency(p.total_revenue || 0)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderStockRemainingView(container) {
    const stockItems = this.currentReportData?.stock_remaining || [];
    container.innerHTML = `
      <div class="card">
        <div class="card-header flex-between">
          <strong>Stock Remaining (${stockItems.length} SKUs)</strong>
          <button type="button" class="btn btn-sm btn-outline" onclick="Reports.setActiveView('summary')">&larr; Summary</button>
        </div>
        <div class="card-body" style="padding:0; overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Product</th>
                <th>Category</th>
                <th class="text-right">Unit Price</th>
                <th class="text-center">Stock Qty</th>
                <th class="text-right">Valuation (KES)</th>
              </tr>
            </thead>
            <tbody>
              ${stockItems.length === 0 ? '<tr><td colspan="6" class="text-center" style="padding:20px; color:#64748b;">No products found.</td></tr>' : ''}
              ${stockItems.map((s, idx) => {
                const qty = parseFloat(s.stock || 0);
                const price = parseFloat(s.price || 0);
                const badgeClass = qty <= 0 ? 'badge-danger' : qty <= 10 ? 'badge-warning' : 'badge-success';
                return `
                  <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${Utils.escapeHtml(s.name || 'Item')}</strong></td>
                    <td>${Utils.escapeHtml(s.category || 'General')}</td>
                    <td class="text-right">KES ${Utils.formatCurrency(price)}</td>
                    <td class="text-center"><span class="badge ${badgeClass}">${qty}</span></td>
                    <td class="text-right"><strong>KES ${Utils.formatCurrency(qty * price)}</strong></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderSearchSuggestions(query) {
    const dropdown = document.getElementById('reportTxSuggestions');
    if (!dropdown) return;

    const q = (query || '').toLowerCase().trim();
    if (!q) {
      dropdown.style.display = 'none';
      return;
    }

    const matches = this.allSales.filter(s => {
      const idStr = (s.id || '').toLowerCase();
      const shortId = idStr.slice(0, 8);
      const cust = (s.customer_name || 'walk-in customer').toLowerCase();
      const ref = (s.payment_reference || '').toLowerCase();
      const method = (s.paymentmethod || s.paymentMethod || '').toLowerCase();
      const itemMatch = (s.items || []).some(i => (i.productname || i.product_name || '').toLowerCase().includes(q));
      return shortId.includes(q) || idStr.includes(q) || cust.includes(q) || ref.includes(q) || method.includes(q) || itemMatch;
    }).slice(0, 8);

    if (matches.length === 0) {
      dropdown.innerHTML = `<div style="padding:12px 14px; font-size:0.85rem; color:var(--text-muted);">No matching transactions found.</div>`;
      dropdown.style.display = 'block';
      return;
    }

    dropdown.innerHTML = matches.map(s => `
      <div class="tx-suggest-item" data-id="${s.id}" style="
        padding:10px 14px;
        border-bottom:1px solid var(--border, #f1f5f9);
        cursor:pointer;
        display:flex;
        justify-content:space-between;
        align-items:center;
      ">
        <div>
          <strong style="font-size:0.9rem;">#${(s.id || '').slice(0, 8).toUpperCase()}</strong>
          <span style="font-size:0.82rem; color:var(--text-muted); margin-left:6px;">${Utils.escapeHtml(s.customer_name || 'Walk-in Customer')}</span>
          <div style="font-size:0.75rem; color:var(--text-muted);">
            ${new Date(s.timestamp).toLocaleString()} &bull; ${Utils.escapeHtml((s.paymentmethod || s.paymentMethod || 'cash').toUpperCase())}
            ${s.payment_reference ? ` &bull; Ref: ${Utils.escapeHtml(s.payment_reference)}` : ''}
          </div>
        </div>
        <strong style="color:var(--primary); font-size:0.9rem;">KES ${Utils.formatCurrency(s.total || 0)}</strong>
      </div>
    `).join('');

    dropdown.style.display = 'block';

    dropdown.querySelectorAll('.tx-suggest-item').forEach(el => {
      el.addEventListener('click', () => {
        dropdown.style.display = 'none';
        const sale = this.allSales.find(s => s.id === el.dataset.id);
        if (sale) this.openTransactionModal(sale);
      });
    });
  },

  openTransactionModal(sale) {
    const items = sale.items || [];
    const { close } = Utils.showModal({
      title: `<i class="bi bi-receipt"></i> Transaction #${(sale.id || '').slice(0, 8).toUpperCase()}`,
      content: `
        <div style="margin-bottom:12px; font-size:0.9rem;">
          <div><strong>Customer:</strong> ${Utils.escapeHtml(sale.customer_name || 'Walk-in Customer')}</div>
          <div><strong>Date:</strong> ${sale.timestamp ? new Date(sale.timestamp).toLocaleString() : '-'}</div>
          <div><strong>Method:</strong> ${Utils.escapeHtml((sale.paymentmethod || sale.paymentMethod || 'cash').toUpperCase())}</div>
          <div><strong>Ref:</strong> ${Utils.escapeHtml(sale.payment_reference || 'N/A')}</div>
          <div><strong>Status:</strong> ${Utils.escapeHtml((sale.payment_status || 'pending').replace('_', ' ').toUpperCase())}</div>
        </div>
        <table class="data-table" style="font-size:0.85rem;">
          <thead><tr><th>Item</th><th class="text-center">Qty</th><th class="text-right">Price</th><th class="text-right">Total</th></tr></thead>
          <tbody>
            ${items.map(i => {
              const qty = parseFloat(i.quantity || 1);
              const price = parseFloat(i.price || 0);
              return `<tr><td>${Utils.escapeHtml(i.productname || 'Item')}</td><td class="text-center">${qty}</td><td class="text-right">${Utils.formatCurrency(price)}</td><td class="text-right">${Utils.formatCurrency(qty * price)}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
        <div style="text-align:right; font-weight:800; font-size:1.1rem; margin-top:12px;">
          Total: KES ${Utils.formatCurrency(sale.total || 0)}
        </div>
      `,
      footer: `
        <button class="btn btn-outline" id="btnCloseTxModal">Close</button>
        <button class="btn btn-primary" id="btnPrintTxReceipt"><i class="bi bi-printer"></i> Print Receipt</button>
      `
    });

    document.getElementById('btnCloseTxModal')?.addEventListener('click', close);
    document.getElementById('btnPrintTxReceipt')?.addEventListener('click', () => {
      close();
      PrintDocs.printThermalInvoice(sale);
    });
  },

  downloadPDF() {
    const el = document.getElementById('printableReportSection');
    if (!el || !this.currentReportData) return Utils.toast('No report to download', 'warning');

    const from = this.currentFilterRange?.from || 'start';
    const to = this.currentFilterRange?.to || 'end';
    const filename = `Autopak_Report_${from}_to_${to}.pdf`;

    if (typeof html2pdf !== 'undefined') {
      html2pdf().set({
        margin: [10, 10, 10, 10],
        filename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      }).from(el).save();
    } else {
      Utils.printHTML(el.outerHTML, filename);
    }
  }
};

window.Reports = Reports;