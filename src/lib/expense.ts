// دسته‌های هزینه — مشترک بین route هزینه‌ها، گزارش سود و زیان و UI
// (قرارداد: route.ts فقط export های مجاز Next دارد؛ ثابت‌ها در لایه lib)
export const EXPENSE_CATEGORIES = ['RENT', 'SALARY', 'UTILITY', 'MARKETING', 'TAX', 'EQUIPMENT', 'OTHER'] as const

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export const EXPENSE_CATEGORY_FA: Record<string, string> = {
  RENT: 'اجاره',
  SALARY: 'حقوق و دستمزد',
  UTILITY: 'آب، برق، گاز و مخابرات',
  MARKETING: 'بازاریابی و تبلیغات',
  TAX: 'مالیات و عوارض',
  EQUIPMENT: 'تجهیزات و ملزومات',
  OTHER: 'سایر',
}
