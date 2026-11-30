const ProductsExcel = {
  exportTemplate() {
    if (!Products.products || !Products.products.length) return Utils.toast('No products available', 'warning');
    
    const data = this.products.map(p => ({
      'Product ID': p.id,
      'Product Name': p.name,
      'Category': p.category || 'General',
      'Unit Price': p.price,
      'Barcode': p.barcode || '',
      'Stock To Add': ''
    }));

    if (typeof XLSX !== 'undefined') {
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Stock Update');
      XLSX.writeFile(wb, `Autopak_Stock_Template.xlsx`);
      Utils.toast('Template exported!', 'success');
    } else {
      Utils.toast('Excel library not loaded', 'danger');
    }
  },

  openImportModal() {
    let parsedRows = [];

    Utils.showModal({
      title: 'Import Stock',
      content: `
        <p style="margin-bottom:16px; color:var(--text-muted);">Upload the completed template. Quantities in the "Stock To Add" column will be added to inventory.</p>
        <input type="file" id="stockFileInput" accept=".xlsx, .xls, .csv" class="form-control" />
        <div id="importPreview" style="margin-top:16px;"></div>
      `,
      footer: `
        <button class="btn btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">Cancel</button>
        <button class="btn btn-success" id="btnApplyImport" style="display:none;">Apply Additions</button>
      `
    });

    document.getElementById('stockFileInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      const reader = new FileReader();
      reader.onload = (event) => {
        const data = new Uint8Array(event.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
        
        parsedRows = [];
        let previewHTML = '<table class="data-table"><thead><tr><th>Product</th><th>+ Adding</th></tr></thead><tbody>';
        
        rows.forEach(r => {
          const id = r['Product ID'] || r['id'];
          const stockToAdd = parseFloat(r['Stock To Add'] || r['stock_to_add'] || 0);
          
          if (id && stockToAdd > 0) {
            const p = this.products.find(prod => prod.id === id);
            if (p) {
              this.parsedImportRows.push({ id: p.id, stock_to_add: stockToAdd });
              previewHTML += `<tr><td>${Utils.escapeHtml(p.name)}</td><td style="color:var(--success); font-weight:bold;">+${stockToAdd}</td></tr>`;
            }
          }
        });
        
        previewHTML += '</tbody></table>';
        document.getElementById('importPreview').innerHTML = previewHTML;
        
        if (parsedRows.length > 0) {
          const btn = document.getElementById('btnApplyImport');
          btn.style.display = 'inline-flex';
          btn.textContent = `Apply to ${this.parsedImportRows.length} Products`;
        }
      };
      reader.readAsArrayBuffer(file);
    });

    document.getElementById('btnApplyImport').addEventListener('click', async () => {
      try {
        await DB._fetch('/api/products/import-stock', {
          method: 'POST',
          body: JSON.stringify({ items: this.parsedRows })
        });
        document.querySelector('.modal-overlay').remove();
        Utils.toast('Stock imported successfully!', 'success');
        Products.loadData();
      } catch (err) {
        Utils.toast(err.message, 'danger');
      }
    });
  },
};