const Products = {
  products: [],
  viewMode: 'inventory',
  categories: [],

  async render() {
    const container = document.getElementById('page-content');
    container.innerHTML = '<div style="padding:40px; text-align:center;">Loading Products...</div>';

    try {
      const response = await fetch('/templates/products.html');
      if (!response.ok) throw new Error('Products template not found');

      container.innerHTML = await response.text();

      this.attachGlobalEvents();
      await this.loadData();

    } catch (error) {
      console.error(error);
      container.innerHTML = `<p style="color:red; padding:20px;">Failed to load Inventory: ${error.message}</p>`;
    }
  },

  async loadData() {
    try {
      const [prodRes, catRes] = await Promise.all([
        DB._fetch('/api/products'),
        DB._fetch('/api/products/categories').catch(() => [])
      ]);
      this.products = Array.isArray(prodRes) ? prodRes : [];
      this.categories = Array.isArray(catRes) ? catRes : [];

      if (this.viewMode === 'inventory') {
        productsInventory.render(this.products, this.categories);
      } else {
        ProductsMatrix.render(this.products, this.categories);
      }
    } catch (e) {
      Utils.toast(e.message, 'danger');
    }
  },

  attachGlobalEvents() {
    document.getElementById('btnViewInventory')?.addEventListener('click', () => this.switchView('inventory'));
    document.getElementById('btnViewMatrix')?.addEventListener('click', () => this.switchView('matrix'));
    document.getElementById('btnExportTemplate')?.addEventListener('click', () => ProductsExcel.exportTemplate());
    document.getElementById('btnImportStock')?.addEventListener('click', () => ProductsExcel.openImportModal());
    document.getElementById('btnAddProduct')?.addEventListener('click', () => ProductsInventory.openModal());
    document.getElementById('btnManageCategories')?.addEventListener('click', () => ProductsCategories.openModal());
  },

  switchView(mode) {
    this.viewMode = mode;
    document.getElementById('inventoryViewContainer').classList.toggle('hidden', mode !== 'inventory');
    document.getElementById('matrixViewCOntainer').classList.toggle('hidden', mode !== 'matrix');
    document.getElementById('btnViewInventory').className = mode === 'inventory' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';
    document.getElementById('btnViewMatrix').className = mode === 'matrix' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';

    this.loadData();
  }
};

window.Products = Products;