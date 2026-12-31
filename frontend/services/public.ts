export interface PublicPricingPlan {
  name: string;
  price: number;
  currency: string;
  billingUnit: string;
  trialDays: number;
  vatIncluded: boolean;
}

function apiBaseUrl() {
  const configured = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, "");
  return process.env.NODE_ENV === "development"
    ? "http://localhost:4000/api/v1"
    : null;
}

const fallbackPlan: PublicPricingPlan = {
  name: "MeloBiz Pro",
  price: 199000,
  currency: "VND",
  billingUnit: "điểm phát/tháng",
  trialDays: 14,
  vatIncluded: false,
};

export async function getActivePlan(): Promise<PublicPricingPlan> {
  const baseUrl = apiBaseUrl();
  if (!baseUrl) return fallbackPlan;

  try {
    const response = await fetch(`${baseUrl}/pricing`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return fallbackPlan;
    const result = (await response.json()) as {
      success: boolean;
      data?: PublicPricingPlan;
    };
    return result.success && result.data ? result.data : fallbackPlan;
  } catch {
    return fallbackPlan;
  }
}

export async function submitContactRequest(input: {
  name: string;
  email: string;
  phone?: string;
  businessName?: string;
  message: string;
}): Promise<string> {
  const baseUrl = apiBaseUrl();
  if (!baseUrl) {
    throw new Error("Chưa cấu hình địa chỉ API liên hệ.");
  }

  const response = await fetch(`${baseUrl}/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const result = (await response.json()) as {
    success?: boolean;
    message?: string;
  };
  if (!response.ok || !result.success) {
    throw new Error(result.message ?? "Không thể gửi yêu cầu tư vấn.");
  }
  return result.message ?? "MeloBiz đã nhận được yêu cầu tư vấn.";
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}₫`;
}
