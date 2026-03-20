import { supabase, robustFetch } from './supabase.ts';

export interface ManagedCategory {
  name: string;
  img: string;
}

export const DEFAULT_CATEGORIES: ManagedCategory[] = [
  { name: 'Fruits & Vegetables', img: 'https://cdn-icons-png.flaticon.com/128/3194/3194591.png' },
  { name: 'Dairy & Eggs', img: 'https://cdn-icons-png.flaticon.com/128/2674/2674505.png' },
  { name: 'Snacks & Drinks', img: 'https://cdn-icons-png.flaticon.com/128/3081/3081986.png' },
  { name: 'Bakery', img: 'https://cdn-icons-png.flaticon.com/128/685/685352.png' },
  { name: 'Personal Care', img: 'https://cdn-icons-png.flaticon.com/128/3405/3405807.png' },
  { name: 'Home Essentials', img: 'https://cdn-icons-png.flaticon.com/128/1046/1046857.png' },
  { name: 'Baby Care', img: 'https://cdn-icons-png.flaticon.com/128/3014/3014315.png' },
  { name: 'Pet Supplies', img: 'https://cdn-icons-png.flaticon.com/128/616/616430.png' },
  { name: 'Pharmacy', img: 'https://cdn-icons-png.flaticon.com/128/2966/2966485.png' }
];

const normalizeCategories = (raw: unknown): ManagedCategory[] => {
  if (!Array.isArray(raw)) return DEFAULT_CATEGORIES;

  const cleaned = raw
    .map((item: any) => ({
      name: String(item?.name || '').trim(),
      img: String(item?.img || '').trim()
    }))
    .filter((item: ManagedCategory) => item.name.length > 0 && item.img.length > 0);

  if (cleaned.length === 0) return DEFAULT_CATEGORIES;

  const seen = new Set<string>();
  return cleaned.filter((item) => {
    const key = item.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const parseCategoriesSetting = (value?: string | null): ManagedCategory[] => {
  if (!value) return DEFAULT_CATEGORIES;
  try {
    return normalizeCategories(JSON.parse(value));
  } catch {
    return DEFAULT_CATEGORIES;
  }
};

export const getManagedCategories = async (): Promise<ManagedCategory[]> => {
  const { data, error } = await robustFetch<any>(
    supabase.from('settings').select('value').eq('key', 'product_categories').maybeSingle()
  );

  if (error) return DEFAULT_CATEGORIES;
  return parseCategoriesSetting(data?.value);
};

export const getCategoryNames = (categories: ManagedCategory[]): string[] => categories.map((category) => category.name);
