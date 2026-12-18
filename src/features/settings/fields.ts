export type Field = {
  name: string;
  label: string;
  type?: "url" | "email" | "number" | "textarea";
  required?: boolean;
  placeholder?: string;
};

export const businessFields: Field[] = [
  { name: "name", label: "Company name", required: true },
  { name: "website", label: "Website", type: "url" },
  { name: "services", label: "Services, one per line", type: "textarea" },
  { name: "idealCustomer", label: "Ideal customer", type: "textarea" },
  { name: "caseStudies", label: "Case studies", type: "textarea" },
  { name: "differentiators", label: "Differentiators", type: "textarea" },
  { name: "tone", label: "Pitch tone", placeholder: "Friendly and direct" },
  { name: "language", label: "Language", required: true, placeholder: "en" },
  {
    name: "timezone",
    label: "Timezone",
    required: true,
    placeholder: "Asia/Kolkata",
  },
  { name: "contactName", label: "Business contact name" },
  { name: "contactEmail", label: "Business contact email", type: "email" },
  {
    name: "workingHours",
    label: "Working hours in your timezone",
    placeholder: "Monday–Friday, 09:00–17:00",
  },
];

export const marketFields: Field[] = [
  {
    name: "country",
    label: "Two-letter country code",
    required: true,
    placeholder: "IN",
  },
  { name: "region", label: "State or region" },
  { name: "city", label: "City" },
  { name: "radius", label: "Radius in km", type: "number" },
  { name: "industries", label: "Industries, one per line", type: "textarea" },
  {
    name: "include",
    label: "Include keywords, one per line",
    type: "textarea",
  },
  {
    name: "exclude",
    label: "Exclude keywords, one per line",
    type: "textarea",
  },
  { name: "limit", label: "Maximum results", type: "number", required: true },
];

export const exclusionFields: Field[] = [
  {
    name: "domains",
    label: "Excluded domains, one per line",
    type: "textarea",
  },
  {
    name: "companies",
    label: "Excluded companies, one per line",
    type: "textarea",
  },
];

export const searchFields: Field[] = [
  { name: "name", label: "Search name", required: true },
  { name: "query", label: "Search terms" },
];

export type SettingsState = {
  message?: string;
  errors?: Record<string, string>;
  saved?: boolean;
};
export type SettingsValue = string | number | null | string[];
export type SettingsValues = Record<string, SettingsValue>;
export function settingsValues(value: unknown): SettingsValues {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as SettingsValues)
    : {};
}

const fieldsByOperation = {
  business: businessFields,
  market: marketFields,
  exclusions: exclusionFields,
  search: searchFields,
  duplicate: [],
  archive: [],
};

export function validateSettings(operation: string, form: FormData) {
  if (!Object.hasOwn(fieldsByOperation, operation)) return null;
  const op = operation as keyof typeof fieldsByOperation;
  const errors: Record<string, string> = {};
  const get = (name: string) => String(form.get(name) ?? "").trim();
  const values: SettingsValues = {};
  for (const field of fieldsByOperation[op]) {
    const value = get(field.name);
    if (field.required && !value) errors[field.name] = "Enter a value.";
    if (
      field.type === "textarea" &&
      !["idealCustomer", "caseStudies", "differentiators"].includes(field.name)
    ) {
      const items = [
        ...new Set(
          value
            .split(/\r?\n/)
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      ];
      if (
        items.length > 50 ||
        items.some(
          (item) => item.length > (field.name === "domains" ? 253 : 160),
        )
      ) {
        errors[field.name] =
          "Enter up to 50 entries within the field length limit.";
      }
      values[field.name] = items;
    } else {
      const maxLength =
        field.type === "textarea"
          ? 1500
          : field.type === "url" || field.type === "email"
            ? 254
            : 120;
      if (value.length > maxLength)
        errors[field.name] = `Use ${maxLength} characters or fewer.`;
      values[field.name] = value;
    }
  }
  if (op === "business") {
    if (values.website) {
      try {
        const url = new URL(String(values.website));
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          !url.hostname.includes(".")
        )
          throw new Error();
        values.website = url.href;
      } catch {
        errors.website = "Enter a public http or https website address.";
      }
    }
    if (
      values.contactEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(values.contactEmail))
    )
      errors.contactEmail = "Enter a valid business email.";
    try {
      new Intl.DateTimeFormat("en", { timeZone: get("timezone") });
    } catch {
      errors.timezone = "Enter an IANA timezone such as Europe/Paris.";
    }
  }
  if (op === "market") {
    values.country = get("country").toUpperCase();
    if (
      !/^[A-Z]{2}$/.test(values.country) ||
      new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(
        values.country,
      ) === undefined
    ) {
      errors.country = "Enter a supported two-letter country code.";
    }
    const limit = Number(get("limit"));
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      errors.limit = "Enter a whole number from 1 to 500.";
    values.limit = limit;
    const radius = get("radius") ? Number(get("radius")) : null;
    if (
      radius !== null &&
      (!Number.isFinite(radius) || radius < 1 || radius > 200 || !values.city)
    )
      errors.radius = "Enter 1–200 km and a city, or leave radius blank.";
    values.radius = radius;
  }
  if (op === "search") {
    values.marketId = get("marketId");
    if (!isUuid(values.marketId)) errors.marketId = "Choose a target market.";
  }
  if (op === "exclusions") {
    const domains = (values.domains as string[]).map((domain) =>
      domain.toLowerCase(),
    );
    if (
      domains.some(
        (domain) =>
          !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
            domain,
          ),
      )
    )
      errors.domains =
        "Enter hostnames such as example.com, without paths or protocols.";
    values.domains = [...new Set(domains)];
  }
  return { op, values, errors };
}
export const isUuid = (value: string) =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
