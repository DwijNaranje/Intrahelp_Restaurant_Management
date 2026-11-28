import React from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  PackageCheck,
  Utensils,
  XCircle,
} from 'lucide-react';
import {
  BillPaymentStatus,
  BillStatus,
  OrderStatus,
  PaymentStatus,
  WaiterCallStatus,
} from '../types/restaurant';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  NEW: 'NEW',
  ACCEPTED: 'ACCEPTED',
  PREPARING: 'PREPARING',
  READY: 'READY',
  SERVED: 'SERVED',
  CANCELLED: 'CANCELLED',
  REJECTED: 'REJECTED',
};

export const OrderStatusBadge: React.FC<{ status: OrderStatus }> = ({ status }) => {
  const styles: Record<
    OrderStatus,
    { bg: string; text: string; border: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    NEW: {
      bg: 'bg-[#FFF7ED]',
      text: 'text-[#C2410C]',
      border: 'border-[#FDBA74]',
      icon: Clock,
    },
    ACCEPTED: {
      bg: 'bg-[#EFF6FF]',
      text: 'text-[#1D4ED8]',
      border: 'border-[#BFDBFE]',
      icon: CheckCircle2,
    },
    PREPARING: {
      bg: 'bg-[#FEFCE8]',
      text: 'text-[#A16207]',
      border: 'border-[#FDE047]',
      icon: ChefHat,
    },
    READY: {
      bg: 'bg-[#ECFDF5]',
      text: 'text-[#047857]',
      border: 'border-[#A7F3D0]',
      icon: PackageCheck,
    },
    SERVED: {
      bg: 'bg-[#F0FDF4]',
      text: 'text-[#15803D]',
      border: 'border-[#BBF7D0]',
      icon: Utensils,
    },
    REJECTED: {
      bg: 'bg-[#FEF2F2]',
      text: 'text-[#B91C1C]',
      border: 'border-[#FECACA]',
      icon: XCircle,
    },
    CANCELLED: {
      bg: 'bg-[#F5F5F4]',
      text: 'text-[#57534E]',
      border: 'border-[#D6D3D1]',
      icon: XCircle,
    },
  };

  const config = styles[status] || styles.NEW;
  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${config.bg} ${config.text} ${config.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {ORDER_STATUS_LABELS[status] || status}
    </span>
  );
};

export const PaymentStatusBadge: React.FC<{ status: PaymentStatus | BillPaymentStatus }> = ({
  status,
}) => {
  const styles: Record<
    PaymentStatus,
    {
      label: string;
      bg: string;
      text: string;
      border: string;
      icon: React.ComponentType<{ className?: string }>;
    }
  > = {
    PAID: {
      label: 'PAID',
      bg: 'bg-[#F0FDF4]',
      text: 'text-[#15803D]',
      border: 'border-[#BBF7D0]',
      icon: CreditCard,
    },
    PARTIALLY_PAID: {
      label: 'PARTIALLY PAID',
      bg: 'bg-[#EFF6FF]',
      text: 'text-[#1D4ED8]',
      border: 'border-[#BFDBFE]',
      icon: CreditCard,
    },
    UNPAID: {
      label: 'UNPAID',
      bg: 'bg-[#FFFBEB]',
      text: 'text-[#B45309]',
      border: 'border-[#FDE68A]',
      icon: Clock,
    },
    VOIDED: {
      label: 'VOIDED',
      bg: 'bg-[#F5F5F4]',
      text: 'text-[#57534E]',
      border: 'border-[#D6D3D1]',
      icon: XCircle,
    },
  };

  const config = styles[status as PaymentStatus] || styles.UNPAID;
  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${config.bg} ${config.text} ${config.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {config.label}
    </span>
  );
};

export const BillStatusBadge: React.FC<{ status: BillStatus }> = ({ status }) => {
  const styles: Record<BillStatus, { label: string; cls: string }> = {
    open: { label: 'UNPAID', cls: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]' },
    partially_paid: {
      label: 'PARTIALLY PAID',
      cls: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
    },
    paid: { label: 'PAID (OPEN SESSION)', cls: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]' },
    closed: { label: 'PAID & CLOSED', cls: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]' },
    voided: { label: 'VOIDED', cls: 'border-[#D6D3D1] bg-[#F5F5F4] text-[#57534E]' },
  };
  const cfg = styles[status] || styles.open;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
};

export const WaiterCallStatusBadge: React.FC<{ status: WaiterCallStatus }> = ({ status }) => {
  const styles: Record<WaiterCallStatus, { label: string; cls: string }> = {
    requested: { label: 'Requested', cls: 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C]' },
    acknowledged: { label: 'Acknowledged', cls: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]' },
    resolved: { label: 'Resolved', cls: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]' },
  };
  const cfg = styles[status];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
};
