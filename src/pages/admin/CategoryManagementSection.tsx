import React, { useState } from 'react';
import { FolderPlus, Pencil, Trash2, Check, X } from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { Category } from '../../types/restaurant';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatINR } from '../../utils/formatters';

export const CategoryManagementSection: React.FC = () => {
  const {
    restaurant: config,
    categories,
    menuItems,
    addCategory,
    updateCategory,
    deleteCategory,
    assignDishToCategory,
  } = useDineStore();

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  const sortedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    addCategory({ name: newName, description: newDesc });
    setNewName('');
    setNewDesc('');
  };

  const startEditing = (cat: Category) => {
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditDesc(cat.description);
  };

  const handleSaveEdit = (categoryId: string) => {
    if (!editName.trim()) return;
    updateCategory(categoryId, { name: editName, description: editDesc });
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[#1C1917]">Categories</h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Organize menu sections for <strong className="font-semibold text-[#1C1917]">{config.name}</strong> and assign dishes to categories.
        </p>
      </div>

      {/* Create New Category Form */}
      <form
        onSubmit={handleAddCategory}
        className="rounded-xl border border-[#E7E0D6] bg-white p-5"
      >
        <h2 className="text-sm font-semibold text-[#1C1917]">Create New Category</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="cat-new-name" className="sr-only">
              Category name
            </label>
            <input
              id="cat-new-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Category name (e.g. South Indian, Tandoor)"
              className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="md:col-span-6">
            <label htmlFor="cat-new-desc" className="sr-only">
              Category description
            </label>
            <input
              id="cat-new-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Short description shown under category heading (optional)"
              className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
            >
              <FolderPlus className="h-4 w-4" />
              Add
            </button>
          </div>
        </div>
      </form>

      {/* Category List */}
      <div className="space-y-3">
        {sortedCategories.map((cat) => {
          const assignedDishes = menuItems.filter((m) => m.categoryId === cat.id);
          const isEditing = editingId === cat.id;

          return (
            <div
              key={cat.id}
              className="rounded-xl border border-[#E7E0D6] bg-white p-5"
            >
              {isEditing ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="rounded-lg border border-[#EA580C] bg-white px-3 py-2 text-sm font-medium text-[#1C1917] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Category description"
                      className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(cat.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] px-3.5 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#FAF8F5]"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-semibold text-[#1C1917]">{cat.name}</h3>
                      <span className="font-mono text-xs text-[#78716C] tabular-nums">
                        · {assignedDishes.length}{' '}
                        {assignedDishes.length === 1 ? 'dish' : 'dishes'}
                      </span>
                    </div>
                    {cat.description && (
                      <p className="mt-1 text-xs text-[#57534E]">{cat.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditing(cat)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0D6] px-2.5 py-1.5 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#FAF8F5]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={categories.length <= 1}
                      onClick={() => setDeleteTarget(cat)}
                      title={
                        categories.length <= 1
                          ? 'At least one category must remain'
                          : `Delete ${cat.name}`
                      }
                      className="rounded-lg p-1.5 text-[#78716C] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Dish Assignment List */}
              {assignedDishes.length > 0 && (
                <div className="mt-4 border-t border-[#F3EFE9] pt-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {assignedDishes.map((dish) => (
                      <div
                        key={dish.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF8F5] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-[#1C1917]">
                            {dish.name}
                          </span>
                          <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                            {formatINR(dish.price)}
                          </span>
                        </div>
                        <select
                          aria-label={`Assign category for ${dish.name}`}
                          value={dish.categoryId}
                          onChange={(e) =>
                            assignDishToCategory(dish.id, e.target.value)
                          }
                          className="rounded-md border border-[#E7E0D6] bg-white px-2 py-1 text-[11px] font-medium text-[#57534E] focus:border-[#EA580C] focus:outline-none"
                        >
                          {sortedCategories.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete category "${deleteTarget?.name || ''}"?`}
        description="Any dishes currently assigned to this category will automatically be moved to your first remaining category so no menu items are lost."
        confirmLabel="Delete Category"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteCategory(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
