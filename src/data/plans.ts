import { interpolate, type Locale, type Messages } from "@/i18n";
import { formatMoney, formatNumber } from "@/lib/format";
import { siteConfig } from "@/config/site";

type PlanKey = "free" | "counter" | "business";

type PlanDefinition = {
  key: PlanKey;
  monthlyPrice: number;
  customers: number;
  users: number;
  historyDays: number | null;
  images: boolean;
  exports: boolean;
  trialDays: number;
  featured: boolean;
  hidden: boolean;
};

export type Plan = {
  key: PlanKey;
  name: string;
  price: string;
  period: string;
  description: string;
  features: string[];
  badge: string | null;
  cta: string;
  href: string;
  featured: boolean;
};

const catalog: readonly PlanDefinition[] = [
  {
    key: "free",
    monthlyPrice: 0,
    customers: 50,
    users: 2,
    historyDays: 60,
    images: false,
    exports: false,
    trialDays: 0,
    featured: false,
    hidden: false,
  },
  {
    key: "counter",
    monthlyPrice: 199,
    customers: 300,
    users: 3,
    historyDays: 365,
    images: true,
    exports: true,
    trialDays: 0,
    featured: false,
    hidden: false,
  },
  {
    key: "business",
    monthlyPrice: 399,
    customers: 1000,
    users: 8,
    historyDays: null,
    images: true,
    exports: true,
    trialDays: 30,
    featured: true,
    hidden: false,
  },
];

export function createPlans(locale: Locale, messages: Messages["plans"]): Plan[] {
  const count = (template: string, value: number) => interpolate(template, { count: formatNumber(locale, value) });

  return catalog
    .filter((plan) => !plan.hidden)
    .map((plan) => {
      const { name, description } = messages.items[plan.key];

      return {
        key: plan.key,
        name,
        description,
        price: formatMoney(locale, plan.monthlyPrice),
        period: messages.period,
        features: [
          count(messages.features.customers, plan.customers),
          count(messages.features.users, plan.users),
          plan.historyDays === null ? messages.features.historyFull : count(messages.features.history, plan.historyDays),
          ...(plan.images ? [messages.features.images] : []),
          ...(plan.exports ? [messages.features.exports] : []),
        ],
        badge: plan.trialDays > 0 ? count(messages.trial, plan.trialDays) : null,
        cta: interpolate(messages.cta, { plan: name }),
        href: `${siteConfig.registerUrl}?plan=${plan.key}`,
        featured: plan.featured,
      };
    });
}
