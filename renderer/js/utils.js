const Utils = {
  company: {
    name: 'AUTOPAK INTERNATIONAL',
    address: 'KPCU Godowns – along Komarocks Road- Off Kangundo Road. P.O Box 42298 – 00100, Nairobi',
    phone: '+254 700 000 000',
    email: 'info@autopak.co.ke',
    pin: 'YOUR_REAL_KRA_PIN'
  },
  companyPrintHeaderHTML: `
    <div id="companyPrintHeader" style="display:none; text-align:center; border-bottom:2px solid #000; margin-bottom:10px;">
      <h2>AUTOPAK INTERNATIONAL</h2>
      <p>KPCU Godowns – along Komarocks Road- Off Kangundo Road. P.O Box 42298 – 00100, Nairobi | Tel: +254 700 000 000</p>
    </div>
  `,

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  formatCurrency(amount) {
    return Number(amount || 0).toFixed(2);
  },

  // ── TOASTS ────────────────────────────────────────────────────────
  toast(msg, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';

      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icon = type === 'success' ? 'check-circle' : 
                 type === 'danger' || type === 'error' ? 'x-circle' : 
                 type === 'warning' ? 'exclamation-triangle' : 'info-circle';
    
    // SECURITY: Escape the message to prevent XSS
    toast.innerHTML = `<i class="bi bi-${icon}"></i> <span>${Utils.escapeHtml(msg)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('fade-out');
      toast.addEventListener('animationend', () => toast.remove());
    }, 4000);
  },

  // ── MODALS (Blurred Background) ───────────────────────────────────
  showModal({ title, content, footer, size = 'modal-md' }) {
    // Remove existing modals to prevent stacking
    document.querySelectorAll('.modal-overlay').forEach(el => el.remove());

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const dialog = document.createElement('div');
    dialog.className = `modal-dialog ${size}`;

    dialog.innerHTML = `
      <div class="modal-header">
        <h5 style="margin:0;">${title}</h5>
        <button class="btn-close-modal" style="background:none; border:none; font-size:1.5rem; cursor:pointer; color:var(--text-muted);">&times;</button>
      </div>
      <div class="modal-body">${content}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    `;

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    // Close logic
    const close = () => overlay.remove();

    // 1. Close on X button
    dialog.querySelector('.btn-close-modal').addEventListener('click', close);

    // 2. Close on backdrop click (clicking outside the white card)
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    // Return close function so the caller can use it
    return { close };
  },

  
  executePrint(passedSale, explicitDocType = null, explicitCopies = null) {
    const sale = passedSale || Utils._activePrintSale;
    if (!sale) return;
    
    // Use explicit values if passed, otherwise read from DOM
    const docType = explicitDocType || document.querySelector('input[name="printDocType"]:checked')?.value || 'invoice';
    const copies = explicitCopies || parseInt(document.getElementById('printCopiesCount')?.value || '1', 10);
    
    // Close modal if it's still open
    document.querySelector('.modal-overlay')?.remove();

    if (docType === 'invoice') {
      const html = Utils.generateInvoiceHTML(sale, copies);
      Utils.printHTML(html, `Invoice_${(sale.id||'').slice(0,8)}`);
    } else {
      const html = Utils.generateDeliveryNoteHTML(sale, copies);
      Utils.printHTML(html, `DeliveryNote_${(sale.id||'').slice(0,8)}`);
    }
  }
};