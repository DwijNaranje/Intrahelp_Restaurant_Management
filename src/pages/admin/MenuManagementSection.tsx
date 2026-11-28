import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { DietaryType, FoodArtworkKey, MenuItem } from '../../types/restaurant';
import { formatINR } from '../../utils/formatters';
import { ARTWORK_PRESET_OPTIONS, DishVisual } from '../../components/FoodArtwork';
import { DietaryMark } from '../../components/DietaryMark';
import { ConfirmDialog } from '../../components/ConfirmDialog';

interface DishFormState {
  name: string;
  description: string;
  price: string;
  categoryId: string;
  stationId: string;
  dietary: DietaryType;
  available: boolean;
  featured: boolean;
  popular: boolean;
  servingNote: string;
  imageUrl: string;
  artworkKey: FoodArtworkKey;
}

export const MenuManagementSection: React.FC = () => {
  const {
    restaurant: config,
    categories,
    kitchenStations,
    menuItems,
    addMenuItem,
    updateMenuItem,
    deleteMenuItem,
    assignDishToStation,
    toggleDishAvailability,
    uploadImageAsset,
    showToast,
  } = useDineStore();

  const defaultStationId = kitchenStations[0]?.id || 'st_main_kitchen';

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'unavailable'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [formError, setFormError] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MenuItem | null>(null);

  const [form, setForm] = useState<DishFormState>({
    name: '',
    description: '',
    price: '',
    categoryId: categories[0]?.id || '',
    stationId: defaultStationId,
    dietary: 'veg',
    available: true,
    featured: false,
    popular: false,
    servingNote: '',
    imageUrl: '',
    artworkKey: 'paneer-masala',
  });

  const categoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const stationMap = useMemo(() => {
    const map: Record<string, string> = {};
    kitchenStations.forEach((s) => {
      map[s.id] = s.name;
    });
    return map;
  }, [kitchenStations]);

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((dish) => {
      if (categoryFilter !== 'all' && dish.categoryId !== categoryFilter) return false;
      if (availabilityFilter === 'available' && !dish.available) return false;
      if (availabilityFilter === 'unavailable' && dish.available) return false;
      if (q) {
        const text =
          `${dish.name} ${dish.description} ${categoryMap[dish.categoryId] || ''} ${stationMap[dish.stationId] || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, search, categoryFilter, availabilityFilter, categoryMap, stationMap]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormError('');
    setForm({
      name: '',
      description: '',
      price: '',
      categoryId: categories[0]?.id || '',
      stationId: defaultStationId,
      dietary: 'veg',
      available: true,
      featured: false,
      popular: false,
      servingNote: '',
      imageUrl: '',
      artworkKey: 'paneer-masala',
    });
    setModalOpen(true);
  };

  const openEditModal = (dish: MenuItem) => {
    setEditingItem(dish);
    setFormError('');
    setForm({
      name: dish.name,
      description: dish.description,
      price: String(dish.price),
      categoryId: dish.categoryId,
      stationId: dish.stationId || defaultStationId,
      dietary: dish.dietary,
      available: dish.available,
      featured: dish.featured,
      popular: dish.popular,
      servingNote: dish.servingNote || '',
      imageUrl: dish.imageUrl || '',
      artworkKey: dish.artworkKey,
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const uploaded = await uploadImageAsset(file, 'dishes', 680);
      setForm((prev) => ({ ...prev, imageUrl: uploaded.url }));
      showToast({
        type: 'success',
        title:
          uploaded.storageProvider === 'supabase'
            ? 'Food photo uploaded to Supabase Storage'
            : 'Food photo attached (Demo Mode)',
        description: 'Save the dish to publish this photograph to the public menu.',
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'Unable to process image.',
      });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveDish = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const parsedPrice = Number(form.price);
    if (!form.name.trim()) {
      setFormError('Dish name is required.');
      return;
    }
    if (!form.description.trim()) {
      setFormError('Please provide a brief dish description.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Enter a valid price in INR greater than 0.');
      return;
    }
    if (!form.categoryId) {
      setFormError('Select a category for this dish.');
      return;
    }

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      price: Math.round(parsedPrice),
      categoryId: form.categoryId,
      stationId: form.stationId || defaultStationId,
      dietary: form.dietary,
      available: form.available,
      featured: form.featured,
      popular: form.popular,
      servingNote: form.servingNote.trim() || undefined,
      imageUrl: form.imageUrl.trim() || undefined,
      artworkKey: form.artworkKey,
    };

    if (editingItem) {
      updateMenuItem(editingItem.id, payload);
    } else {
      addMenuItem(payload);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Menu &amp; Stock Management
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Add dishes, edit INR prices, assign Kitchen Stations, and toggle stock for{' '}
            {config.name}.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] sm:self-auto whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Add New Dish
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E7E0D6] bg-white p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dishes by name, category, or kitchen station..."
            className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2 pr-3 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          >
            <option value="all">All Categories ({menuItems.length})</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by availability"
            value={availabilityFilter}
            onChange={(e) =>
              setAvailabilityFilter(e.target.value as 'all' | 'available' | 'unavailable')
            }
            className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-medium text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="available">Available Only</option>
            <option value="unavailable">Out of Stock Only</option>
          </select>
        </div>
      </div>

      {/* Menu Table */}
      <div className="overflow-hidden rounded-xl border border-[#E7E0D6] bg-white">
        {filteredDishes.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#1C1917]">No dishes match your filter</p>
            <p className="mt-1 text-xs text-[#57534E]">
              Try clearing your search or adjusting the category filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
                  <th className="px-4 py-3">Dish</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Kitchen Station</th>
                  <th className="px-4 py-3">Dietary</th>
                  <th className="px-4 py-3 text-right">Price (INR)</th>
                  <th className="px-4 py-3 text-center">Stock Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE9]">
                {filteredDishes.map((dish) => (
                  <tr key={dish.id} className="transition-colors hover:bg-[#FAF8F5]/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E7E0D6] bg-[#F3ECE2]">
                          <DishVisual
                            imageUrl={dish.imageUrl}
                            artworkKey={dish.artworkKey}
                            alt={dish.name}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 max-w-xs">
                          <p className="truncate font-semibold text-[#1C1917]">{dish.name}</p>
                          <p className="truncate text-xs text-[#78716C]">{dish.description}</p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs font-medium text-[#57534E]">
                      {categoryMap[dish.categoryId] || 'Uncategorized'}
                    </td>

                    <td className="px-4 py-3">
                      <select
                        aria-label={`Kitchen station for ${dish.name}`}
                        value={dish.stationId || defaultStationId}
                        onChange={(e) => assignDishToStation(dish.id, e.target.value)}
                        className="rounded-md border border-[#E7E0D6] bg-[#FAF8F5] px-2 py-1 text-xs font-medium text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      >
                        {kitchenStations.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="px-4 py-3">
                      <DietaryMark dietary={dish.dietary} />
                    </td>

                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                      {formatINR(dish.price)}
                    </td>

                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleDishAvailability(dish.id, !dish.available)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          dish.available
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]'
                            : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                        }`}
                      >
                        {dish.available ? 'Available' : 'Out of Stock'}
                      </button>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(dish)}
                          aria-label={`Edit ${dish.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0D6] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#FAF8F5]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(dish)}
                          aria-label={`Delete ${dish.name}`}
                          className="rounded-lg p-1.5 text-[#78716C] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Dish Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? 'Edit menu dish' : 'Add new menu dish'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-[2px]"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E7E0D6] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7E0D6] px-6 py-4">
              <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                {editingItem ? `Edit "${editingItem.name}"` : 'Add New Menu Dish'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#78716C] hover:bg-[#F3EFE9] hover:text-[#1C1917]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDish} className="flex-1 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
                {/* Image preview + Upload controls */}
                <div className="space-y-3 sm:col-span-5">
                  <div className="aspect-[4/3] overflow-hidden rounded-xl border border-[#E7E0D6] bg-[#F3ECE2]">
                    <DishVisual
                      imageUrl={form.imageUrl}
                      artworkKey={form.artworkKey}
                      alt={form.name || 'Dish preview'}
                      className="h-full w-full"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#F3EFE9]">
                      <Upload className="h-3.5 w-3.5 text-[#EA580C]" />
                      {uploadingImage ? 'Processing image...' : 'Upload Food Photo'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        className="sr-only"
                      />
                    </label>

                    {form.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="w-full rounded-lg border border-[#E7E0D6] px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        Remove Uploaded Photo
                      </button>
                    )}

                    <div>
                      <label
                        htmlFor="dish-artwork-preset"
                        className="block text-[11px] font-medium text-[#78716C]"
                      >
                        Built-In Verified Photo Asset
                      </label>
                      <select
                        id="dish-artwork-preset"
                        value={form.artworkKey}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            artworkKey: e.target.value as FoodArtworkKey,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1.5 text-xs text-[#1C1917]"
                      >
                        {ARTWORK_PRESET_OPTIONS.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Dish Fields */}
                <div className="space-y-4 sm:col-span-7">
                  <div>
                    <label htmlFor="dish-name" className="block text-xs font-medium text-[#57534E]">
                      Dish Name *
                    </label>
                    <input
                      id="dish-name"
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="e.g. Chicken Dum Biryani"
                      className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="dish-price" className="block text-xs font-medium text-[#57534E]">
                        Price (INR ₹) *
                      </label>
                      <input
                        id="dish-price"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={form.price}
                        onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                        placeholder="350"
                        className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917] tabular-nums focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="dish-category" className="block text-xs font-medium text-[#57534E]">
                        Category *
                      </label>
                      <select
                        id="dish-category"
                        value={form.categoryId}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, categoryId: e.target.value }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      >
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="dish-station" className="block text-xs font-medium text-[#57534E]">
                      Kitchen Station Routing *
                    </label>
                    <select
                      id="dish-station"
                      value={form.stationId}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, stationId: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    >
                      {kitchenStations.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="dish-desc" className="block text-xs font-medium text-[#57534E]">
                      Description *
                    </label>
                    <textarea
                      id="dish-desc"
                      rows={3}
                      required
                      value={form.description}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, description: e.target.value }))
                      }
                      placeholder="Describe key ingredients, cooking style, and accompaniments..."
                      className="mt-1 w-full resize-none rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="dish-serving" className="block text-xs font-medium text-[#57534E]">
                      Portion / Serving Note (Optional)
                    </label>
                    <input
                      id="dish-serving"
                      type="text"
                      value={form.servingNote}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, servingNote: e.target.value }))
                      }
                      placeholder="e.g. Serves 2 · With mint chutney"
                      className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Dietary Choice */}
                  <div>
                    <span className="block text-xs font-medium text-[#57534E]">Dietary Type</span>
                    <div className="mt-1.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, dietary: 'veg' }))}
                        className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          form.dietary === 'veg'
                            ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#E7E0D6] bg-white text-[#57534E]'
                        }`}
                      >
                        Vegetarian
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, dietary: 'non-veg' }))}
                        className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          form.dietary === 'non-veg'
                            ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                            : 'border-[#E7E0D6] bg-white text-[#57534E]'
                        }`}
                      >
                        Non-Vegetarian
                      </button>
                    </div>
                  </div>

                  {/* Toggles */}
                  <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs font-medium text-[#1C1917]">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.available}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, available: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#EA580C]"
                      />
                      Available for Ordering
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.featured}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, featured: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#EA580C]"
                      />
                      Featured Dish
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.popular}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, popular: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#EA580C]"
                      />
                      House Favourite
                    </label>
                  </div>
                </div>
              </div>

              {formError && (
                <p role="alert" className="mt-4 text-xs font-medium text-[#DC2626]">
                  {formError}
                </p>
              )}

              <div className="mt-6 flex items-center justify-end gap-3 border-t border-[#E7E0D6] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#E7E0D6] bg-white px-4 py-2 text-sm font-medium text-[#1C1917] hover:bg-[#FAF8F5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#EA580C] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
                >
                  {editingItem ? 'Save Changes' : 'Create Dish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.name || ''}"?`}
        description="This dish will be removed from your digital menu and from any active local demo cart."
        confirmLabel="Delete Dish"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMenuItem(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
