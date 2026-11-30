const ProductsCategories = {
  openModal() {
    Utils.showModal({
      title : 'Manage Product Categories & Parameters',
      content: `
      <div class="form-group">
        <label class="form-label">Category Name *</label>
        <input type="text" id="catNameInput" class="form-control" placeholder="e.g. Pipes, Water Tanks, Hardware"/>
      </div>
      <div class="form-group">
        <label class="form-label">Parameters (comma-separated, leave blank if none)</label>
        <input type="text" id="catParamsInput" class="form-control" placeholders="e.g. Outer Diameter (mm), Nominal Size (in), PN, SDR" />
      </div>
      <div style="margin-top:14px;">
        <strong>Existing Categories:</strong>
        <ul style="margin-top:6px; padding-left:0; list-style:none; font-size:0.85rem;">
          ${(Products.categories || []).length ? (Products.categories || []).map(c => `
            <li style="display:flex; justify-content:space-between; align-items:center;gap:8px; padding:6px 0; border-bottom:1px solid var(--border);">
              <span>
              <strong>${Utils.escapeHtml(c.name)}</strong>:
              ${(c.attributes_schema || []).map(a => Utils.escapeHtml(a.label)).join(', ') || 'No custom parameters'}
              </span>
              <span style="display:flex; gap:6px; flex-shrink:0;">
                <button class="btn btn-secondary btn-sm" onclick="Products.editCategory(${c.id})" title="Edit">
                  <i class="bi bi-pencil"></i>
                </button>
              <button class="btn btn-danger btn-sm" onclick="Products.deleteCategory(${c.id})", title="Delete">
                <i class="bi bi-trash"></i>
              </button>
            </span>
        </li>
      `).join('') : '<li style="color:var(--text-muted); padding:6px 0;">No categories defined yet.</li>'}
      </ul>
      </div>
    `,
    footer: `
    <button class="btn btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">Close</button>
    <button class="btn btn-primary" id="btnSaveCategory">Save Category</button>
    `
          });
          document.getElementById('btnSaveCategory').addEventListener('click', async () => {
            const name = document.getElementById('catNameInput').value.trim();
            const rawParams = document.getElementById('catParamsInput').value.trim();
            if (!name) return Utils.toast('Category name is required', 'warning');

            const attributes_schema = rawParams
              ? rawParams.split(',').map(s => s.trim()).filter(Boolean).map(label => ({
                key: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
                label,
                type: 'text'
              }))
              : [];

              try {
                await DB._fetch('/api/products/categories', {
                  method: 'POST',
                  body: JSON.stringify({ name, attributes_schema })
                });
                document.querySelector('.modal-overlay').remove();
                Utils.toast('Category saved!', 'success');
                this.loadList();
              } catch (e) {
                Utils.toast(e.message, 'danger');
              }
          });
        },

        editCategory(id) {
          const cat = this.categories.find(c => c.id === id);
          if (!cat) return;

          document.getElementById('catNameInput').value = cat.name;
          document.getElementById('catParamsInput').value = (cat.attributes_schema || [])
            .map(a => a.label)
            .join(', ');

          const saveBtn = document.getElementById('btnSaveCategory');
          if (saveBtn) saveBtn.textContent = 'Update Category';
          document.getElementById('catParamsInput').focus();
        },

        async deleteCategory(id) {
          const cat = this.categories.find(c => c.id === id);
          const name = cat ? cat.name : 'this category';
          if (!confirm(`Delete category "${name}"? Existing products in this category will remain intact.`)) return;

          try {
            await DB._fetch(`/api/products/categories/${id}`, { method: 'DELETE' });
            document.querySelector('.modal-overlay')?.remove();
            Utils.toast(`Category "${name}" deleted`, 'success');
            await this.loadList();
            this.openCategoryModal();
          } catch (e) {
            Utils.toast(e.message, 'danger');
          }
        },
      };