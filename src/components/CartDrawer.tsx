import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChefHat,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useDineStore } from '../context/DineStoreContext';
import { CheckoutFormData, OrderRecord, OrderSnapshotItem } from '../types/restaurant';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  formatINR,
  formatTableDisplay,
  generateOrderId,
  normalizeTableCode,
  validateIndianPhone,
} from '../utils/formatters';
import { DietaryMark } from './DietaryMark';
import { DishVisual } from './FoodArtwork';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTable?: string;
  activeSessionId?: string;
  onSessionResolved?: (sessionId: string) => void;
}

type DrawerStep = 'cart' | 'checkout' | 'whatsapp-handoff' | 'order-confirmed';

interface PendingWhatsAppHandoff {
  orderId: string;
  message: string;
  waUrl: string;
  customer: CheckoutFormData;
  items: OrderSnapshotItem[];
  totalAmount: number;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  onClose,
  initialTable = '',
  activeSessionId,
  onSessionResolved,
}) => {
  const navigate = useNavigate();
  const {
    restaurant,
    menuItems,
    cart,
    getSessionById,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    createDineInOrder,
    createWhatsAppOrder,
    showToast,
  } = useDineStore();

  const normalizedInitialTable = normalizeTableCode(initialTable);
  const activeSession = getSessionById(activeSessionId);

  const [step, setStep] = useState<DrawerStep>('cart');
  const [form, setForm] = useState<CheckoutFormData>({
    customerName: activeSession?.guestName || '',
    customerPhone: activeSession?.guestPhone || '',
    tableNumber: normalizedInitialTable || '',
    specialInstructions: '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof CheckoutFormData, string>>>({});
  const [waHandoff, setWaHandoff] = useState<PendingWhatsAppHandoff | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);

  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);

  const idempotencyKeyRef = useRef<string>(
    `idem_ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  const cartFingerprint = useMemo(
    () => cart.map((c) => `${c.dishId}:${c.quantity}`).sort().join('|'),
    [cart]
  );

  useEffect(() => {
    idempotencyKeyRef.current = `idem_ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setSubmitError('');
  }, [cartFingerprint]);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      tableNumber: normalizedInitialTable || prev.tableNumber,
      customerName: prev.customerName || activeSession?.guestName || '',
      customerPhone: prev.customerPhone || activeSession?.guestPhone || '',
    }));
  }, [normalizedInitialTable, activeSession?.guestName, activeSession?.guestPhone]);

  useEffect(() => {
    if (!open && (step === 'whatsapp-handoff' || step === 'order-confirmed')) {
      setStep('cart');
    }
  }, [open, step]);

  const enrichedCart = useMemo(() => {
    return cart
      .map((ci) => {
        const dish = menuItems.find((m) => m.id === ci.dishId);
        if (!dish) return null;
        return {
          dish,
          quantity: ci.quantity,
          subtotal: dish.price * ci.quantity,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [cart, menuItems]);

  const totalItems = useMemo(
    () => enrichedCart.reduce((sum, entry) => sum + entry.quantity, 0),
    [enrichedCart]
  );

  const totalAmount = useMemo(
    () => enrichedCart.reduce((sum, entry) => sum + entry.subtotal, 0),
    [enrichedCart]
  );

  if (!open) return null;

  const validateCheckout = (): boolean => {
    const nextErrors: Partial<Record<keyof CheckoutFormData, string>> = {};
    if (!form.customerName.trim() || form.customerName.trim().length < 2) {
      nextErrors.customerName = 'Please enter your name.';
    }
    if (!form.customerPhone.trim() || !validateIndianPhone(form.customerPhone)) {
      nextErrors.customerPhone = 'Enter a valid 10-digit mobile number.';
    }
    if (!form.tableNumber.trim()) {
      nextErrors.tableNumber = 'Please select or enter your table number.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const buildItemSnapshot = (): OrderSnapshotItem[] =>
    enrichedCart.map((entry) => ({
      dishId: entry.dish.id,
      name: entry.dish.name,
      price: entry.dish.price,
      quantity: entry.quantity,
      subtotal: entry.subtotal,
      stationId: entry.dish.stationId,
    }));

  // PRIMARY: PLACE ORDER (Pay at Restaurant Counter after meal)
  const handlePlaceOrder = async () => {
    if (enrichedCart.length === 0 || isSubmittingOrder) return;
    if (!validateCheckout()) return;

    setIsSubmittingOrder(true);
    setSubmitError('');
    try {
      const snapshotItems = buildItemSnapshot();
      const result = await createDineInOrder({
        customerName: form.customerName,
        customerPhone: form.customerPhone,
        tableNumber: form.tableNumber,
        specialInstructions: form.specialInstructions,
        items: snapshotItems,
        totalAmount,
        sessionId: activeSessionId,
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (onSessionResolved) onSessionResolved(result.session.id);
      setConfirmedOrder(result.order);
      setStep('order-confirmed');

      showToast({
        type: 'success',
        title: `Order ${result.order.id} placed`,
        description: `Sent to Kitchen for ${formatTableDisplay(result.order.tableNumber)}. Pay at counter after your meal.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not place order right now. Please try again.';
      setSubmitError(msg);
      showToast({
        type: 'error',
        title: 'Order submission failed',
        description: msg,
      });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // SECONDARY: ORDER THROUGH WHATSAPP (preserved)
  const handleChooseWhatsAppOrder = async () => {
    if (enrichedCart.length === 0 || isSubmittingOrder) return;
    if (!validateCheckout()) return;

    setIsSubmittingOrder(true);
    setSubmitError('');
    try {
      const requestedOrderId = generateOrderId();
      const snapshotItems = buildItemSnapshot();

      const created = await createWhatsAppOrder({
        orderId: requestedOrderId,
        customerName: form.customerName.trim(),
        customerPhone: form.customerPhone.trim(),
        tableNumber: form.tableNumber.trim(),
        specialInstructions: form.specialInstructions.trim(),
        items: snapshotItems,
        totalAmount,
        sessionId: activeSessionId,
        idempotencyKey: idempotencyKeyRef.current,
      });

      const persistedOrderId = created.id || requestedOrderId;
      const persistedTotal = created.totalAmount || totalAmount;
      const message = buildWhatsAppOrderMessage({
        restaurant,
        customer: form,
        items: snapshotItems,
        totalAmount: persistedTotal,
        orderId: persistedOrderId,
      });
      const waUrl = buildWhatsAppUrl(restaurant.whatsappNumber, message);

      if (created.sessionId && onSessionResolved) {
        onSessionResolved(created.sessionId);
      }

      setWaHandoff({
        orderId: persistedOrderId,
        message,
        waUrl,
        customer: { ...form },
        items: snapshotItems,
        totalAmount: persistedTotal,
      });
      setStep('whatsapp-handoff');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not save WhatsApp order. Please try again.';
      setSubmitError(msg);
      showToast({
        type: 'error',
        title: 'Order submission failed',
        description: msg,
      });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleCopyMessage = async () => {
    if (!waHandoff) return;
    try {
      await navigator.clipboard.writeText(waHandoff.message);
      setCopiedMessage(true);
      showToast({
        type: 'success',
        title: 'Order message copied',
        description: 'Paste it directly into WhatsApp.',
      });
      window.setTimeout(() => setCopiedMessage(false), 2500);
    } catch {
      showToast({
        type: 'error',
        title: 'Copy unavailable',
        description: 'Copy the message from the preview box below.',
      });
    }
  };

  const handleTrackWhatsAppOrder = () => {
    if (!waHandoff) return;
    const targetId = waHandoff.orderId;
    clearCart();
    setWaHandoff(null);
    setStep('cart');
    onClose();
    navigate(`/track/${encodeURIComponent(targetId)}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order Cart and Checkout"
      className="fixed inset-0 z-50 flex justify-end bg-[#1C1917]/55 backdrop-blur-[2px]"
    >
      <div className="flex-1" onClick={onClose} aria-hidden="true" />

      <div className="flex h-full w-full max-w-lg flex-col border-l border-[#E7E0D6] bg-[#FAF8F5] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#E7E0D6] bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => setStep('cart')}
                aria-label="Go back"
                className="rounded-lg p-1.5 text-[#57534E] transition-colors hover:bg-[#F3EFE9] hover:text-[#1C1917]"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                {step === 'cart' && 'Your Order Tray'}
                {step === 'checkout' && 'Confirm & Place Order'}
                {step === 'whatsapp-handoff' && 'Send Order on WhatsApp'}
                {step === 'order-confirmed' && 'Order Placed Successfully'}
              </h2>
              <p className="text-xs text-[#78716C]">
                {restaurant.name}
                {normalizedInitialTable ? ` · ${formatTableDisplay(normalizedInitialTable)}` : ''}
                {step !== 'whatsapp-handoff' && step !== 'order-confirmed' && totalItems > 0
                  ? ` · ${totalItems} ${totalItems === 1 ? 'item' : 'items'}`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout drawer"
            className="rounded-lg p-2 text-[#57534E] transition-colors hover:bg-[#F3EFE9] hover:text-[#1C1917]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* STEP 1: CART ITEMS */}
        {step === 'cart' && (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-5">
              {enrichedCart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E7E0D6] bg-white text-[#78716C]">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-[#1C1917]">
                    Your order tray is empty
                  </h3>
                  <p className="mt-1.5 max-w-xs text-sm text-[#57534E]">
                    Explore the {restaurant.name} menu and add freshly prepared dishes to order
                    from your table.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-6 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
                  >
                    Browse Menu
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeSession && (
                    <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs text-[#166534]">
                      Adding to active dining session{' '}
                      <strong className="font-mono">{activeSession.sessionCode}</strong> (
                      {formatTableDisplay(activeSession.tableCode)}). Pay your consolidated bill at
                      the restaurant counter after your meal.
                    </div>
                  )}

                  {enrichedCart.map(({ dish, quantity, subtotal }) => (
                    <div
                      key={dish.id}
                      className="flex gap-3.5 rounded-xl border border-[#E7E0D6] bg-white p-3.5"
                    >
                      <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#F3ECE2]">
                        <DishVisual
                          imageUrl={dish.imageUrl}
                          artworkKey={dish.artworkKey}
                          alt={dish.name}
                          className="h-full w-full"
                        />
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <DietaryMark dietary={dish.dietary} showLabel={false} />
                            <h4 className="mt-0.5 truncate text-sm font-semibold text-[#1C1917]">
                              {dish.name}
                            </h4>
                            <p className="font-mono text-xs text-[#78716C] tabular-nums">
                              {formatINR(dish.price)} each
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFromCart(dish.id)}
                            aria-label={`Remove ${dish.name}`}
                            className="rounded-md p-1.5 text-[#78716C] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg border border-[#E7E0D6] bg-[#FAF8F5]">
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(dish.id, quantity - 1)}
                              aria-label={`Decrease quantity of ${dish.name}`}
                              className="flex h-8 w-8 items-center justify-center text-[#1C1917] hover:bg-[#F3EFE9]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[1.75rem] text-center font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(dish.id, quantity + 1)}
                              aria-label={`Increase quantity of ${dish.name}`}
                              className="flex h-8 w-8 items-center justify-center text-[#1C1917] hover:bg-[#F3EFE9]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <span className="font-mono text-sm font-semibold text-[#1C1917] tabular-nums">
                            {formatINR(subtotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {enrichedCart.length > 0 && (
              <div className="border-t border-[#E7E0D6] bg-white px-5 py-4">
                <div className="flex items-center justify-between text-sm text-[#57534E]">
                  <span>Items ({totalItems})</span>
                  <span className="font-mono font-medium text-[#1C1917] tabular-nums">
                    {formatINR(totalAmount)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-[#F3EFE9] pt-2.5 text-base font-semibold text-[#1C1917]">
                  <span>Order Subtotal</span>
                  <span className="font-mono tabular-nums">{formatINR(totalAmount)}</span>
                </div>
                <p className="mt-1 text-xs text-[#78716C]">
                  {restaurant.gstPercent > 0
                    ? `GST (${restaurant.gstPercent}%) applies on your final table bill. Pay at the counter after your meal.`
                    : 'No advance online payment required — pay at the counter after your meal.'}
                </p>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-[#E7E0D6] bg-white px-4 py-2.5 text-sm font-medium text-[#1C1917] transition-colors hover:bg-[#FAF8F5] whitespace-nowrap"
                  >
                    Add More Dishes
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('checkout')}
                    className="flex-1 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
                  >
                    Proceed to Order
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* STEP 2: GUEST DETAILS + PAY-AT-COUNTER ORDER SUBMISSION */}
        {step === 'checkout' && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <div className="space-y-4 rounded-xl border border-[#E7E0D6] bg-white p-4">
                <h3 className="text-sm font-semibold text-[#1C1917]">Guest &amp; Table Details</h3>

                <div>
                  <label
                    htmlFor="checkout-name"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    Guest Name *
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    value={form.customerName}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, customerName: e.target.value }));
                      if (errors.customerName)
                        setErrors((prev) => ({ ...prev, customerName: undefined }));
                    }}
                    placeholder="e.g. Rohan Deshmukh"
                    className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                  {errors.customerName && (
                    <p className="mt-1 text-xs text-[#DC2626]">{errors.customerName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-phone"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    Mobile Number *
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    value={form.customerPhone}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, customerPhone: e.target.value }));
                      if (errors.customerPhone)
                        setErrors((prev) => ({ ...prev, customerPhone: undefined }));
                    }}
                    placeholder="e.g. +91 98220 12345"
                    className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                  {errors.customerPhone && (
                    <p className="mt-1 text-xs text-[#DC2626]">{errors.customerPhone}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="checkout-table"
                      className="block text-xs font-medium text-[#57534E]"
                    >
                      Table Number *
                    </label>
                    {normalizedInitialTable && (
                      <span className="text-[11px] font-semibold text-[#15803D]">
                        Auto-detected from Table QR
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {restaurant.tables.map((tbl) => (
                      <button
                        key={tbl}
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({ ...prev, tableNumber: tbl }));
                          if (errors.tableNumber)
                            setErrors((prev) => ({ ...prev, tableNumber: undefined }));
                        }}
                        className={`rounded-md border px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                          normalizeTableCode(form.tableNumber) === normalizeTableCode(tbl)
                            ? 'border-[#EA580C] bg-[#EA580C] text-white'
                            : 'border-[#E7E0D6] bg-[#FAF8F5] text-[#1C1917] hover:border-[#D6CBC0]'
                        }`}
                      >
                        {tbl}
                      </button>
                    ))}
                  </div>
                  <input
                    id="checkout-table"
                    type="text"
                    value={form.tableNumber}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, tableNumber: e.target.value }));
                      if (errors.tableNumber)
                        setErrors((prev) => ({ ...prev, tableNumber: undefined }));
                    }}
                    placeholder="e.g. T05"
                    className="mt-2 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                  {errors.tableNumber && (
                    <p className="mt-1 text-xs text-[#DC2626]">{errors.tableNumber}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-notes"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    Kitchen Instructions (Optional)
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={2}
                    value={form.specialInstructions}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, specialInstructions: e.target.value }))
                    }
                    placeholder="e.g. Less spicy, Jain preparation, serve starters first"
                    className="mt-1.5 w-full resize-none rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Order Summary */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <h3 className="text-sm font-semibold text-[#1C1917]">Order Summary</h3>
                <ul className="mt-3 divide-y divide-[#F3EFE9]">
                  {enrichedCart.map(({ dish, quantity, subtotal }) => (
                    <li
                      key={dish.id}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate text-[#1C1917]">
                        {dish.name}{' '}
                        <span className="font-mono text-xs text-[#78716C]">× {quantity}</span>
                      </span>
                      <span className="font-mono font-medium text-[#1C1917] tabular-nums">
                        {formatINR(subtotal)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex items-center justify-between border-t border-[#E7E0D6] pt-3 text-base font-semibold text-[#1C1917]">
                  <span>Order Subtotal</span>
                  <span className="font-mono tabular-nums">{formatINR(totalAmount)}</span>
                </div>
                <p className="mt-2 flex items-start gap-2 rounded-lg bg-[#FFFBEB] p-2.5 text-[11px] leading-relaxed text-[#92400E]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                  <span>
                    Pay at the restaurant counter after your meal (Cash, UPI, or Card accepted at
                    the counter).
                  </span>
                </p>
              </div>
            </div>

            {/* PAY-AT-COUNTER ORDER ACTIONS */}
            <div className="space-y-2.5 border-t border-[#E7E0D6] bg-white px-5 py-4">
              {submitError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
                >
                  {submitError}
                </div>
              )}

              <button
                type="button"
                disabled={isSubmittingOrder}
                onClick={() => void handlePlaceOrder()}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-[#EA580C] px-4 py-3.5 text-left text-white transition-colors hover:bg-[#C2410C] disabled:opacity-65"
              >
                <div className="flex items-center gap-3">
                  {isSubmittingOrder ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                  ) : (
                    <ChefHat className="h-5 w-5 shrink-0" />
                  )}
                  <div>
                    <p className="text-sm font-bold tracking-wide leading-tight">
                      {isSubmittingOrder ? 'PLACING ORDER...' : 'PLACE ORDER'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-white/90">
                      Sends directly to Kitchen · Pay at counter after your meal
                    </p>
                  </div>
                </div>
                <span className="font-mono text-sm font-semibold tabular-nums shrink-0">
                  {formatINR(totalAmount)}
                </span>
              </button>

              <button
                type="button"
                disabled={isSubmittingOrder}
                onClick={() => void handleChooseWhatsAppOrder()}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#15803D] bg-[#F0FDF4] px-4 py-3 text-left text-[#166534] transition-colors hover:bg-[#DCFCE7] disabled:opacity-65"
              >
                <div className="flex items-center gap-3">
                  <MessageCircle className="h-5 w-5 shrink-0 text-[#15803D]" />
                  <div>
                    <p className="text-sm font-semibold leading-tight">Order through WhatsApp</p>
                    <p className="mt-0.5 text-[11px] text-[#166534]/80">
                      Also send formatted order summary via WhatsApp · Pay at counter
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: ORDER CONFIRMED (PAY AT COUNTER) */}
        {step === 'order-confirmed' && confirmedOrder && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-6">
              <div className="text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F0FDF4] text-[#15803D]">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <p className="mt-3 text-xs font-bold tracking-wide text-[#15803D]">
                  SENT TO SPICE GARDEN KITCHEN
                </p>
                <h3 className="mt-1 font-display text-2xl font-semibold text-[#1C1917]">
                  Thank you, {confirmedOrder.customerName}!
                </h3>
                <p className="mt-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#166534]">
                  Your order has been placed successfully. You can pay at the restaurant counter
                  after your meal.
                </p>
              </div>

              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4 text-sm">
                <div className="flex items-center justify-between border-b border-[#F3EFE9] py-2">
                  <span className="text-[#78716C]">Order ID</span>
                  <span className="font-mono font-semibold text-[#1C1917]">
                    {confirmedOrder.id}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-[#F3EFE9] py-2">
                  <span className="text-[#78716C]">Table</span>
                  <span className="font-mono font-semibold text-[#1C1917]">
                    {formatTableDisplay(confirmedOrder.tableNumber)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-[#F3EFE9] py-2">
                  <span className="text-[#78716C]">Order Status</span>
                  <span className="font-mono text-xs font-semibold text-[#C2410C]">
                    {confirmedOrder.orderStatus}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-[#F3EFE9] py-2">
                  <span className="text-[#78716C]">Payment Status</span>
                  <span className="font-medium text-[#B45309]">UNPAID · Pay at Counter</span>
                </div>
                <div className="flex items-center justify-between pt-2.5 text-base font-semibold">
                  <span className="text-[#1C1917]">Order Subtotal</span>
                  <span className="font-mono text-[#1C1917] tabular-nums">
                    {formatINR(confirmedOrder.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-[#E7E0D6] bg-white px-5 py-4">
              <button
                type="button"
                onClick={() => {
                  const targetId = confirmedOrder.id;
                  onClose();
                  navigate(`/track/${encodeURIComponent(targetId)}`);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
              >
                Track Live Order Status
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('cart');
                  onClose();
                }}
                className="w-full rounded-lg border border-[#E7E0D6] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
              >
                Back to Menu (Order More Anytime)
              </button>
            </div>
          </div>
        )}

        {/* WHATSAPP HANDOFF STEP */}
        {step === 'whatsapp-handoff' && waHandoff && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
              <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                  <div>
                    <p className="text-xs font-bold text-[#166534]">
                      ORDER SAVED · {waHandoff.orderId}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#166534]">
                      Your order has been placed successfully. You can pay at the restaurant counter
                      after your meal. Send the formatted message below to Spice Garden&apos;s
                      WhatsApp desk if desired.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#1C1917]">WhatsApp Order Message</p>
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage()}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E7E0D6] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
                  >
                    {copiedMessage ? (
                      <>
                        <Check className="h-3 w-3 text-[#15803D]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy Text
                      </>
                    )}
                  </button>
                </div>
                <pre className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#FAF8F5] p-3 font-mono text-[11px] leading-relaxed text-[#44403C]">
                  {waHandoff.message}
                </pre>
              </div>
            </div>

            <div className="space-y-2 border-t border-[#E7E0D6] bg-white px-5 py-4">
              <a
                href={waHandoff.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#166534]"
              >
                <MessageCircle className="h-4 w-4" />
                Open in WhatsApp
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={handleTrackWhatsAppOrder}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E7E0D6] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
              >
                Track Live Order ({waHandoff.orderId})
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
