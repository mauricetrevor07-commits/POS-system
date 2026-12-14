const PrintDocs = {
  _activePrintSale: null,

  printStyles: `
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Inter', Arial, sans-serif; }
    .doc-container { max-width: 800px; margin: 0 auto 30px auto; padding: 25px; border: 1px solid #ddd; background: #fff; color: #111; font-size: 13px; line-height: 1.4; }
    .header-table { width: 100%; margin-bottom: 20px; border-collapse: collapse; }
    .header-table td { vertical-align: top; border: none; padding: 0; }
    .company-title { font-size: 20px; font-weight: 700; color: #1e3a8a; letter-spacing: -0.5px; }
    .company-sub { font-size: 11px; color: #555; margin-top: 4px; line-height: 1.4; }
    .doc-badge { text-align: right; }
    .doc-type { font-size: 18px; font-weight: 700; color: #1e3a8a; text-transform: uppercase; }
    .copy-label { display: inline-block; font-size: 11px; font-weight: 700; background: #f1f5f9; color: #475569; padding: 3px 8px; border-radius: 4px; margin-top: 4px; border: 1px solid #cbd5e1; }
    .meta-box { width: 100%; border: 1px solid #e2e8f0; border-radius: 6px; margin-bottom: 20px; background: #f8fafc; border-collapse: collapse; }
    .meta-box td { padding: 8px 12px; font-size: 12px; border: 1px solid #e2e8f0; vertical-align: top; }
    .meta-label { font-weight: 600; color: #475569; font-size: 11px; text-transform: uppercase; margin-bottom: 2px; }
    .meta-value { font-weight: 600; color: #0f172a; }
    .items-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    .items-table th { background: #1e3a8a; color: #fff; text-align: left; padding: 8px 10px; font-size: 11px; font-weight: 600; text-transform: uppercase; border: 1px solid #1e3a8a; }
    .items-table td { padding: 8px 10px; border: 1px solid #e2e8f0; font-size: 12px; }
    .items-table tr:nth-child(even) td { background: #fafafa; }
    .text-right { text-align: right; }
    .text-center { text-align: center; }
    .totals-table { width: 45%; margin-left: auto; margin-bottom: 25px; border-collapse: collapse; }
    .totals-table td { padding: 6px 10px; border: 1px solid #e2e8f0; font-size: 12px; }
    .grand-total { font-size: 14px; font-weight: 700; background: #f1f5f9; color: #1e3a8a; }
    .sign-grid { display: flex; justify-content: space-between; margin-top: 30px; gap: 20px; }
    .sign-box { flex: 1; border-top: 1px dashed #94a3b8; padding-top: 8px; font-size: 11px; text-align: center; color: #475569; }
    .footer-note { text-align: center; margin-top: 25px; font-size: 11px; color: #64748b; font-style: italic; }
    @media print {
      body { padding: 0; }
      .doc-container { border: none; padding: 0; width: 100%; max-width: 100%; }
      .page-break { page-break-after: always; break-after: page; height: 0; }
    }
    @page { size: A4; margin: 12mm; }
  `,

  getCompanyHeaderHTML(includePin = true) {
    const branch = window.currentBranch || {};
    const address = branch.location || Utils.company.address;
    const phone = branch.phone || branch.whatsapp || Utils.company.phone;
    const branchName = branch.name ? ` — ${Utils.escapeHtml(branch.name)}` : '';
    const pinLine = includePin && Utils.company.pin
      ? ` | <strong>Company PIN: ${Utils.escapeHtml(Utils.company.pin)}</strong>`
      : '';

    return `
      <div class="company-title">${Utils.escapeHtml(Utils.company.name)}</div>
      <div class="company-sub">
        Manufacturers of Quality HDPE Pipes, Fittings &amp; Heavy Duty Sacks${branchName}<br>
        ${Utils.escapeHtml(address)} | Tel: ${Utils.escapeHtml(phone)}<br>
        Email: ${Utils.escapeHtml(Utils.company.email)}${pinLine}
      </div>
    `;
  },

  printHTML(html, title) {
    const win = window.open('', '_blank', 'width=900,height=750');
    if (!win) return Utils.toast('Please allow popups to print this document', 'warning');

    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>${Utils.escapeHtml(title)}</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
        <style>
          body { padding: 20px; color: #111; font-family: 'Inter', Arial, sans-serif; font-size: 13px; }
          ${PrintDocs.printStyles}
        </style>
      </head>
      <body>${html}</body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.onload = () => {
      win.print();
      win.onafterprint = () => win.close();
    };
  },

  getCopyName(copyIndex) {
    switch (copyIndex) {
      case 1: return 'ORIGINAL (CUSTOMER COPY)';
      case 2: return 'DUPLICATE (ACCOUNTS / STORE COPY)';
      case 3: return 'TRIPLICATE (GATE PASS / AUDIT COPY)';
      default: return `COPY #${copyIndex}`;
    }
  },

  _buildItemRows(items) {
    return items.map((it, idx) => {
      const name  = it.productname || it.productName || it.name || it.product_name || 'Item';
      const sku   = it.barcode || it.sku || it.code || '';
      const qty   = parseFloat(it.quantity || it.qty || 1);
      const price = parseFloat(it.unit_price || it.price || it.unitprice || 0);
      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td><strong>${Utils.escapeHtml(name)}</strong>${sku ? `<div style="font-size:10px;color:#64748b;">${Utils.escapeHtml(sku)}</div>` : ''}</td>
          <td class="text-center">${qty}</td>
          <td class="text-right">KES ${Utils.formatCurrency(price)}</td>
          <td class="text-right">KES ${Utils.formatCurrency(qty * price)}</td>
        </tr>
      `;
    }).join('');
  },

  generateInvoiceHTML(sale, copiesCount = 1) {
    let items = sale.items || [];
    if (typeof items === 'string') {
      try { items = JSON.parse(items); } catch (_) { items = []; }
    }
    const invoiceNum = `INV-${(sale.id || '').slice(0, 8).toUpperCase()}`;
    const dateStr = new Date(sale.timestamp || Date.now()).toLocaleString();
    const customerName = sale.customer_name || sale.customerName || 'Walk-in Customer';
    const customerKRA = sale.kra_pin || sale.customer_kra_pin || 'N/A';
    const paymentMethod = (sale.paymentMethod || sale.paymentmethod || 'Mobile Money').replace('_', ' ').toUpperCase();
    const paymentRef = sale.payment_reference || sale.payment_ref || 'N/A';

    const subtotalAmount = sale.subtotal !== undefined && sale.subtotal !== null
      ? parseFloat(sale.subtotal)
      : items.reduce((acc, it) => acc + (parseFloat(it.price || it.unit_price || it.unitprice || 0) * parseFloat(it.quantity || it.qty || 1)), 0);

    const vatAmount = sale.vat_amount !== undefined && sale.vat_amount !== null
      ? parseFloat(sale.vat_amount)
      : Math.round(subtotalAmount * 0.16 * 100) / 100;

    const vatRate = sale.vat_rate !== undefined && sale.vat_rate !== null
      ? parseFloat(sale.vat_rate)
      : (vatAmount > 0 ? 0.16 : 0);

    const totalAmount = parseFloat(sale.total || (subtotalAmount + vatAmount));
    const rowsHTML = PrintDocs._buildItemRows(items);
    const headerHTML = PrintDocs.getCompanyHeaderHTML(true);

    let fullHTML = '';
    for (let c = 1; c <= copiesCount; c++) {
      fullHTML += `
        <div class="doc-container">
          <table class="header-table">
            <tr>
              <td>${headerHTML}</td>
              <td class="doc-badge">
                <div class="doc-type">TAX INVOICE</div>
                <div class="copy-label">${Utils.getCopyName(c)}</div>
              </td>
            </tr>
          </table>

          <table class="meta-box">
            <tr>
              <td style="width:50%;">
                <div class="meta-label">Billed To (Customer):</div>
                <div class="meta-value">${Utils.escapeHtml(customerName)}</div>
                <div style="font-size:11px; margin-top:3px;">
                  <strong>Customer KRA PIN:</strong> <span style="font-weight:700; color:#0f172a;">${Utils.escapeHtml(customerKRA !== 'N/A' ? customerKRA : 'N/A (Walk-in)')}</span>
                </div>
                ${sale.customer_address ? `<div style="font-size:10px; color:#64748b; margin-top:2px;">Address: ${Utils.escapeHtml(sale.customer_address)}</div>` : ''}
              </td>
              <td style="width:25%;">
                <div class="meta-label">Invoice No:</div>
                <div class="meta-value">${invoiceNum}</div>
                <div class="meta-label" style="margin-top:6px;">Date &amp; Time:</div>
                <div class="meta-value" style="font-size:11px;">${dateStr}</div>
              </td>
              <td style="width:25%;">
                <div class="meta-label">Payment Method:</div>
                <div class="meta-value">${Utils.escapeHtml(paymentMethod)}</div>
                ${sale.credit_terms ? `
                  <div class="meta-label" style="margin-top:6px; color:#166534;">Credit Terms:</div>
                  <div class="meta-value" style="font-size:11px; font-weight:700; color:#166534;">${Utils.escapeHtml(sale.credit_terms)}</div>
                  ${sale.due_date ? `
                    <div class="meta-label" style="margin-top:4px; color:#dc2626;">Payment Due Date:</div>
                    <div class="meta-value" style="font-size:11px; font-weight:700; color:#dc2626;">${new Date(sale.due_date).toLocaleDateString()}</div>
                  ` : ''}
                ` : `
                  <div class="meta-label" style="margin-top:6px;">Ref No:</div>
                  <div class="meta-value" style="font-size:11px;">${Utils.escapeHtml(paymentRef)}</div>
                `}
              </td>
            </tr>
          </table>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width:5%;" class="text-center">#</th>
                <th style="width:45%;">Item Description / Specification</th>
                <th style="width:12%;" class="text-center">Qty / Units</th>
                <th style="width:18%;" class="text-right">Unit Price</th>
                <th style="width:20%;" class="text-right">Total Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHTML || '<tr><td colspan="5" class="text-center">No items</td></tr>'}</tbody>
          </table>

          <table class="totals-table">
            <tr>
              <td>Subtotal (Excl. VAT):</td>
              <td class="text-right">KES ${Utils.formatCurrency(subtotalAmount)}</td>
            </tr>
            <tr>
              <td>Value Added Tax (${vatRate > 0 ? (vatRate * 100) + '%' : '0% Exempt'}):</td>
              <td class="text-right">KES ${Utils.formatCurrency(vatAmount)}</td>
            </tr>
            <tr class="grand-total">
              <td><strong>Grand Total (Incl. VAT):</strong></td>
              <td class="text-right"><strong>KES ${Utils.formatCurrency(totalAmount)}</strong></td>
            </tr>
          </table>

          <div class="sign-grid">
            <div class="sign-box"><strong>Prepared / Dispatched By</strong><br><br>${Utils.escapeHtml(sale.created_by || 'Cashier / Admin')}</div>
            <div class="sign-box"><strong>Customer Acknowledged</strong><br><br>Signature &amp; Date</div>
            <div class="sign-box"><strong>Official Stamp &amp; Seal</strong><br><br>${Utils.escapeHtml(Utils.company.name)}</div>
          </div>

          <div class="footer-note">
            Goods once sold are not returnable without prior authorization. Tax compliant invoice. Thank you for your business!
          </div>
        </div>
        ${c < copiesCount ? '<div class="page-break"></div>' : ''}
      `;
    }
    return fullHTML;
  },

  generateDeliveryNoteHTML(sale, copiesCount = 1) {
    let items = sale.items || [];
    if (typeof items === 'string') {
      try { items = JSON.parse(items); } catch (_) { items = []; }
    }
    const dnNum = `DN-${(sale.id || '').slice(0, 8).toUpperCase()}`;
    const invoiceNum = `INV-${(sale.id || '').slice(0, 8).toUpperCase()}`;
    const dateStr = new Date(sale.timestamp || Date.now()).toLocaleString();
    const customerName = sale.customer_name || sale.customerName || 'Walk-in Customer';
    const customerKRA = sale.kra_pin || sale.customer_kra_pin || 'N/A';
    const rowsHTML = PrintDocs._buildItemRows(items);
    const headerHTML = PrintDocs.getCompanyHeaderHTML(true);

    let fullHTML = '';
    for (let c = 1; c <= copiesCount; c++) {
      fullHTML += `
        <div class="doc-container">
          <table class="header-table">
            <tr>
              <td>${headerHTML}</td>
              <td class="doc-badge">
                <div class="doc-type">DELIVERY NOTE</div>
                <div class="copy-label">${Utils.getCopyName(c)}</div>
              </td>
            </tr>
          </table>

          <table class="meta-box">
            <tr>
              <td style="width:50%;">
                <div class="meta-label">Deliver To Customer:</div>
                <div class="meta-value">${Utils.escapeHtml(customerName)}</div>
                ${customerKRA !== 'N/A' ? `<div style="font-size:11px; margin-top:2px;"><strong>KRA PIN:</strong> ${Utils.escapeHtml(customerKRA)}</div>` : ''}
                <div style="font-size:11px; margin-top:2px;">Destination: ${Utils.escapeHtml(sale.customer_address || 'Customer Premises / Site')}</div>
              </td>
              <td style="width:25%;">
                <div class="meta-label">Delivery Note No:</div>
                <div class="meta-value">${dnNum}</div>
                <div class="meta-label" style="margin-top:6px;">Invoice Ref:</div>
                <div class="meta-value" style="font-size:11px;">${invoiceNum}</div>
              </td>
              <td style="width:25%;">
                <div class="meta-label">Date &amp; Time:</div>
                <div class="meta-value" style="font-size:11px;">${dateStr}</div>
                <div class="meta-label" style="margin-top:6px;">Status:</div>
                <div class="meta-value" style="color:#16a34a; font-weight:700;">DISPATCHED</div>
              </td>
            </tr>
          </table>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width:5%;" class="text-center">#</th>
                <th style="width:45%;">Item Description / Specification</th>
                <th style="width:12%;" class="text-center">Qty / Units</th>
                <th style="width:18%;" class="text-right">Unit Price (KES)</th>
                <th style="width:20%;" class="text-right">Total Amount (KES)</th>
              </tr>
            </thead>
            <tbody>${rowsHTML || '<tr><td colspan="5" class="text-center">No items</td></tr>'}</tbody>
          </table>

          <table class="totals-table">
            <tr>
              <td>Total Lines:</td>
              <td class="text-right">${items.length} line(s)</td>
            </tr>
            <tr class="grand-total">
              <td><strong>Grand Total:</strong></td>
              <td class="text-right"><strong>KES ${Utils.formatCurrency(parseFloat(sale.total || 0))}</strong></td>
            </tr>
          </table>

          <table class="meta-box" style="margin-top:15px;">
            <tr>
              <td><div class="meta-label">Vehicle Reg / Driver:</div><div class="meta-value" style="font-weight:normal;">______________________________________</div></td>
              <td><div class="meta-label">Storekeeper / Dispatcher:</div><div class="meta-value">${Utils.escapeHtml(sale.created_by || 'Store Keeper')}</div></td>
            </tr>
          </table>

          <div style="margin-top:15px; font-size:11px; color:#334155; border:1px solid #e2e8f0; padding:10px; border-radius:6px; background:#f8fafc;">
            <strong>Customer Acknowledgement:</strong><br>
            I / We confirm that the above goods have been received in complete quantity, sound condition and good order.
          </div>

          <div class="sign-grid">
            <div class="sign-box"><strong>Received By (Full Name)</strong><br><br>___________________________</div>
            <div class="sign-box"><strong>ID / Mobile Number</strong><br><br>___________________________</div>
            <div class="sign-box"><strong>Signature &amp; Official Stamp</strong><br><br>___________________________</div>
          </div>
        </div>
        ${c < copiesCount ? '<div class="page-break"></div>' : ''}
      `;
    }
    return fullHTML;
  },

  generateTransferNoteHTML(transfer, copiesCount = 1) {
    const items = transfer.items || [];
    const trNum = `TRF-${(transfer.id || '').slice(0, 8).toUpperCase()}`;
    const dateStr = new Date(transfer.created_at || Date.now()).toLocaleString();
    const fromName = transfer.from_branch_name || `Branch ${transfer.from_branch_id}`;
    const toName = transfer.to_branch_name || `Branch ${transfer.to_branch_id}`;
    const headerHTML = PrintDocs.getCompanyHeaderHTML(false);

    const rowsHTML = items.map((it, idx) => {
      const name = it.product_name || it.productname || 'Product';
      const sku = it.barcode || '';
      const qty = parseFloat(it.quantity || 0);
      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td><strong>${Utils.escapeHtml(name)}</strong>${sku ? `<div style="font-size:10px;color:#64748b;">SKU: ${Utils.escapeHtml(sku)}</div>` : ''}</td>
          <td class="text-center"><strong>${qty}</strong></td>
          <td>Good Condition</td>
        </tr>
      `;
    }).join('');

    let fullHTML = '';
    for (let c = 1; c <= copiesCount; c++) {
      const copyLabel = c === 1 ? 'ORIGINAL (Dispatched)' : c === 2 ? 'DUPLICATE (Store Copy)' : 'TRIPLICATE (Transit Copy)';
      fullHTML += `
        <div class="doc-container">
          <table class="header-table">
            <tr>
              <td>${headerHTML}</td>
              <td class="doc-badge">
                <div class="doc-type" style="background:#0284c7; color:#fff; padding:6px 12px; border-radius:4px; font-weight:700;">INTER-BRANCH STOCK TRANSFER</div>
                <div class="copy-label">${copyLabel}</div>
              </td>
            </tr>
          </table>

          <table class="meta-box">
            <tr>
              <td style="width:35%;">
                <div class="meta-label">Origin / Source Branch:</div>
                <div class="meta-value" style="color:#0284c7; font-weight:700;">${Utils.escapeHtml(fromName)}</div>
                <div style="font-size:11px; margin-top:2px; color:#64748b;">Dispatched By: ${Utils.escapeHtml(transfer.created_by || 'Staff')}</div>
              </td>
              <td style="width:35%;">
                <div class="meta-label">Destination Branch:</div>
                <div class="meta-value" style="color:#166534; font-weight:700;">${Utils.escapeHtml(toName)}</div>
                <div style="font-size:11px; margin-top:2px; color:#64748b;">Status: <strong>${Utils.escapeHtml((transfer.status || 'PENDING').toUpperCase())}</strong></div>
              </td>
              <td style="width:30%;">
                <div class="meta-label">Transfer Voucher No:</div>
                <div class="meta-value">${trNum}</div>
                <div class="meta-label" style="margin-top:6px;">Date &amp; Time:</div>
                <div class="meta-value" style="font-size:11px;">${dateStr}</div>
              </td>
            </tr>
          </table>

          ${transfer.notes ? `
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:8px 12px; margin-bottom:12px; font-size:12px;">
              <strong>Transfer Notes / Reason:</strong> ${Utils.escapeHtml(transfer.notes)}
            </div>
          ` : ''}

          <table class="items-table">
            <thead>
              <tr>
                <th style="width:8%;" class="text-center">#</th>
                <th style="width:52%;">Item Description / Specification</th>
                <th style="width:20%;" class="text-center">Transfer Quantity</th>
                <th style="width:20%;">Condition</th>
              </tr>
            </thead>
            <tbody>${rowsHTML || '<tr><td colspan="4" class="text-center">No transfer items</td></tr>'}</tbody>
          </table>

          <div class="sign-grid" style="margin-top:30px;">
            <div class="sign-box"><strong>Dispatched By (Source Branch)</strong><br><br>${Utils.escapeHtml(transfer.created_by || 'Staff')}<br>Signature &amp; Date</div>
            <div class="sign-box"><strong>Transporter / Driver</strong><br><br>Name: ____________________<br>Vehicle: __________________</div>
            <div class="sign-box"><strong>Received &amp; Verified By (Dest. Branch)</strong><br><br>${Utils.escapeHtml(transfer.received_by || '____________________')}<br>Signature &amp; Date</div>
          </div>
        </div>
        ${c < copiesCount ? '<div class="page-break"></div>' : ''}
      `;
    }
    return fullHTML;
  },

  showPrintDialog(sale) {
    PrintDocs._activePrintSale = sale;
    const saleId = (sale.id || '').slice(0, 8).toUpperCase();
    const role = (typeof currentUser !== 'undefined' && currentUser?.role) || localStorage.getItem('userRole') || 'staff';
    const isApproved = (sale.payment_status || '').toLowerCase() === 'approved';

    if (role !== 'admin' && !isApproved) {
      const { close } = Utils.showModal({
        title: `<i class="bi bi-shield-lock-fill" style="color:#f59e0b;"></i> Printing Restricted`,
        content: `
          <div style="text-align:center; padding:15px 10px;">
            <div style="font-size:3rem; color:#f59e0b; margin-bottom:12px;"><i class="bi bi-hourglass-split"></i></div>
            <h4 style="margin-bottom:8px; font-weight:700; color:#1e293b;">Awaiting Admin Approval</h4>
            <p style="color:#475569; font-size:0.95rem; line-height:1.5;">
              Tax Invoices and Delivery Notes cannot be printed before payment is approved by the Administrator.
            </p>
            <div style="background:#fef3c7; color:#92400e; padding:10px 14px; border-radius:8px; font-size:0.85rem; margin-top:14px; font-weight:500;">
              Status: <strong>Pending Approval (Ref: ${Utils.escapeHtml(sale.payment_reference || sale.payment_ref || 'N/A')})</strong>
            </div>
          </div>
        `,
        footer: `<button class="btn btn-primary btn-block" id="btnUnderstood">Understood</button>`
      });
      document.getElementById('btnUnderstood').addEventListener('click', close);
      return;
    }

    const { close } = Utils.showModal({
      title: `<i class="bi bi-printer"></i> Print Document`,
      content: `
        <div style="padding: 10px 0;">
          <p style="margin-bottom: 16px; color: #475569;">
            Select document type and number of copies to print for <strong>Sale #${saleId}</strong>.
            ${!isApproved ? '<span class="badge badge-warning" style="margin-left:6px;">Admin Preview Mode</span>' : ''}
          </p>
          <div class="form-group" style="margin-bottom: 16px;">
            <label style="font-weight:600; display:block; margin-bottom:6px;">Document Type</label>
            <div style="display:flex; gap:12px;">
              <label style="flex:1; border:1.5px solid var(--border); padding:10px; border-radius:8px; cursor:pointer; display:flex; align-items:center; gap:8px;">
                <input type="radio" name="printDocType" value="invoice" checked />
                <div><strong>Tax Invoice</strong><div style="font-size:0.75rem; color:#64748b;">With 16% VAT &amp; KRA PIN</div></div>
              </label>
              <label style="flex:1; border:1.5px solid var(--border); padding:10px; border-radius:8px; cursor:pointer; display:flex; align-items:center; gap:8px;">
                <input type="radio" name="printDocType" value="delivery_note" />
                <div><strong>Delivery Note</strong><div style="font-size:0.75rem; color:#64748b;">Quantities &amp; dispatch note</div></div>
              </label>
            </div>
          </div>
          <div class="form-group" style="margin-bottom: 16px;">
            <label style="font-weight:600; display:block; margin-bottom:6px;">Number of Copies</label>
            <select id="printCopiesCount" class="form-control">
              <option value="1">1 Copy (Original only)</option>
              <option value="2" selected>2 Copies (Customer + Accounts/Store)</option>
              <option value="3">3 Copies (Customer + Accounts + Gate Pass)</option>
              <option value="4">4 Copies</option>
              <option value="5">5 Copies</option>
            </select>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-outline" id="btnCancelPrint">Cancel</button>
        <button class="btn btn-outline" id="btnPreviewPDF"><i class="bi bi-file-earmark-pdf"></i> View as PDF</button>
        <button class="btn btn-primary" id="btnExecutePrint"><i class="bi bi-printer"></i> Print Now</button>
      `
    });

    const getSelection = () => ({
      docType: document.querySelector('input[name="printDocType"]:checked')?.value || 'invoice',
      copies: parseInt(document.getElementById('printCopiesCount')?.value || '1', 10)
    });

    document.getElementById('btnCancelPrint').addEventListener('click', close);
    document.getElementById('btnPreviewPDF').addEventListener('click', () => {
      const { docType, copies } = getSelection();
      close();
      PrintDocs.previewPDF(docType, copies);
    });
    document.getElementById('btnExecutePrint').addEventListener('click', () => {
      const { docType, copies } = getSelection();
      close();
      PrintDocs.executePrint(sale, docType, copies);
    });
  },

  previewPDF(docType = 'invoice', copies = 1) {
    const sale = PrintDocs._activePrintSale;
    if (!sale) return;

    const docHTML = docType === 'invoice'
      ? PrintDocs.generateInvoiceHTML(sale, copies)
      : PrintDocs.generateDeliveryNoteHTML(sale, copies);

    const { close } = Utils.showModal({
      title: `<i class="bi bi-file-earmark-pdf"></i> PDF Preview – ${docType === 'invoice' ? 'Tax Invoice' : 'Delivery Note'}`,
      size: 'modal-lg',
      content: `
        <div style="max-height:75vh; overflow-y:auto; background:#475569; padding:20px; border-radius:8px;">
          <div id="pdfRenderArea" style="background:white; max-width:760px; margin:0 auto; box-shadow:0 8px 30px rgba(0,0,0,0.3); border-radius:4px; padding:20px;">
            <style>${PrintDocs.printStyles}</style>
            ${docHTML}
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-outline" id="btnClosePreview">Close Preview</button>
        <button class="btn btn-outline" id="btnDownloadPDF"><i class="bi bi-download"></i> Download PDF</button>
        <button class="btn btn-primary" id="btnPrintFromPreview"><i class="bi bi-printer"></i> Print Document</button>
      `
    });

    document.getElementById('btnClosePreview').addEventListener('click', close);
    document.getElementById('btnDownloadPDF').addEventListener('click', () => {
      PrintDocs.downloadPDFFromPreview(`${docType === 'invoice' ? 'Invoice' : 'DeliveryNote'}_${(sale.id || '').slice(0, 8)}`);
    });
    document.getElementById('btnPrintFromPreview').addEventListener('click', () => {
      close();
      PrintDocs.executePrint(sale, docType, copies);
    });
  },

  downloadPDFFromPreview(filename) {
    const element = document.getElementById('pdfRenderArea');
    if (!element) return;
    if (typeof html2pdf !== 'undefined') {
      html2pdf().set({
        margin: [5, 5, 5, 5],
        filename: `${filename}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      }).from(element).save();
    } else {
      window.print();
    }
  },

  executePrint(passedSale, docType = 'invoice', copies = 1) {
    const sale = passedSale || PrintDocs._activePrintSale;
    if (!sale) return;
    document.querySelector('.modal-overlay')?.remove();

    const html = docType === 'invoice'
      ? PrintDocs.generateInvoiceHTML(sale, copies)
      : PrintDocs.generateDeliveryNoteHTML(sale, copies);
    const prefix = docType === 'invoice' ? 'Invoice' : 'DeliveryNote';
    PrintDocs.printHTML(html, `${prefix}_${(sale.id || '').slice(0, 8)}`);
  }
};

// Keep Utils.* working seamlessly for all existing modules
if (typeof Utils !== 'undefined') {
  Object.assign(Utils, PrintDocs);
}
window.PrintDocs = PrintDocs;