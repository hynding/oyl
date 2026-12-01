import { Id } from '../core/id.js'
import { Consumable } from './consumable.js'
import type { MealItem, MealType } from './meal-item.js'
import { MealTemplate } from './meal-template.js'
import type { NutritionFacts } from './nutrients.js'

type Food = { n: number; name: string; slug: string; grams: number; household: string; facts: Omit<NutritionFacts, 'servingSize'> }

/**
 * Common whole foods the starter meals are built from. Facts are per the household serving,
 * rounded from USDA FoodData Central (SR Legacy / FNDDS) values — good enough to plan with.
 */
const FOODS: Food[] = [
  { n: 1, name: 'Rolled oats', slug: 'rolled_oats', grams: 40, household: '½ cup dry', facts: { calories: 150, protein: 5, totalCarbohydrate: 27, dietaryFiber: 4, totalFat: 3 } },
  { n: 2, name: 'Banana', slug: 'banana', grams: 118, household: '1 medium', facts: { calories: 105, protein: 1.3, totalCarbohydrate: 27, dietaryFiber: 3.1, totalSugars: 14, totalFat: 0.4 } },
  { n: 3, name: 'Egg', slug: 'egg', grams: 50, household: '1 large', facts: { calories: 72, protein: 6.3, totalCarbohydrate: 0.4, totalFat: 4.8, cholesterol: 186 } },
  { n: 4, name: 'Whole-wheat toast', slug: 'whole_wheat_toast', grams: 32, household: '1 slice', facts: { calories: 80, protein: 4, totalCarbohydrate: 14, dietaryFiber: 2, totalFat: 1, sodium: 140 } },
  { n: 5, name: 'Greek yogurt, plain nonfat', slug: 'greek_yogurt', grams: 170, household: '¾ cup', facts: { calories: 100, protein: 17, totalCarbohydrate: 6, totalSugars: 6, totalFat: 0.7 } },
  { n: 6, name: 'Blueberries', slug: 'blueberries', grams: 74, household: '½ cup', facts: { calories: 42, protein: 0.5, totalCarbohydrate: 11, dietaryFiber: 1.8, totalSugars: 7, totalFat: 0.2 } },
  { n: 7, name: 'Granola', slug: 'granola', grams: 30, household: '¼ cup', facts: { calories: 140, protein: 3, totalCarbohydrate: 20, dietaryFiber: 2, totalSugars: 7, totalFat: 5.5 } },
  { n: 8, name: 'Chicken breast, cooked', slug: 'chicken_breast', grams: 112, household: '4 oz', facts: { calories: 185, protein: 35, totalCarbohydrate: 0, totalFat: 4 } },
  { n: 9, name: 'Brown rice, cooked', slug: 'brown_rice', grams: 195, household: '1 cup', facts: { calories: 216, protein: 5, totalCarbohydrate: 45, dietaryFiber: 3.5, totalFat: 1.8 } },
  { n: 10, name: 'Broccoli, cooked', slug: 'broccoli', grams: 156, household: '1 cup', facts: { calories: 55, protein: 3.7, totalCarbohydrate: 11, dietaryFiber: 5, totalFat: 0.6 } },
  { n: 11, name: 'Salmon, cooked', slug: 'salmon', grams: 112, household: '4 oz', facts: { calories: 233, protein: 25, totalCarbohydrate: 0, totalFat: 14 } },
  { n: 12, name: 'Sweet potato, baked', slug: 'sweet_potato', grams: 114, household: '1 medium', facts: { calories: 103, protein: 2.3, totalCarbohydrate: 24, dietaryFiber: 3.8, totalFat: 0.2 } },
  { n: 13, name: 'Mixed salad greens', slug: 'salad_greens', grams: 85, household: '2 cups', facts: { calories: 20, protein: 1.5, totalCarbohydrate: 3.5, dietaryFiber: 2, totalFat: 0.2 } },
  { n: 14, name: 'Olive oil', slug: 'olive_oil', grams: 13.5, household: '1 tbsp', facts: { calories: 119, protein: 0, totalCarbohydrate: 0, totalFat: 13.5, saturatedFat: 1.9 } },
  { n: 15, name: 'Whole-wheat tortilla', slug: 'whole_wheat_tortilla', grams: 45, household: '1 tortilla', facts: { calories: 130, protein: 4, totalCarbohydrate: 22, dietaryFiber: 3, totalFat: 3.5, sodium: 300 } },
  { n: 16, name: 'Black beans, cooked', slug: 'black_beans', grams: 86, household: '½ cup', facts: { calories: 114, protein: 7.6, totalCarbohydrate: 20, dietaryFiber: 7.5, totalFat: 0.5 } },
  { n: 17, name: 'Peanut butter', slug: 'peanut_butter', grams: 32, household: '2 tbsp', facts: { calories: 190, protein: 7, totalCarbohydrate: 7, dietaryFiber: 2, totalFat: 16, sodium: 140 } },
  { n: 18, name: 'Apple', slug: 'apple', grams: 182, household: '1 medium', facts: { calories: 95, protein: 0.5, totalCarbohydrate: 25, dietaryFiber: 4.4, totalSugars: 19, totalFat: 0.3 } },
  { n: 19, name: 'Almonds', slug: 'almonds', grams: 28, household: '1 oz (23 nuts)', facts: { calories: 164, protein: 6, totalCarbohydrate: 6, dietaryFiber: 3.5, totalFat: 14 } },
  { n: 20, name: 'Ground turkey 93% lean, cooked', slug: 'ground_turkey', grams: 112, household: '4 oz', facts: { calories: 170, protein: 22, totalCarbohydrate: 0, totalFat: 9 } },
  { n: 21, name: 'Whole-wheat pasta, cooked', slug: 'whole_wheat_pasta', grams: 140, household: '1 cup', facts: { calories: 174, protein: 7.5, totalCarbohydrate: 37, dietaryFiber: 6, totalFat: 0.8 } },
  { n: 22, name: 'Marinara sauce', slug: 'marinara_sauce', grams: 125, household: '½ cup', facts: { calories: 70, protein: 2, totalCarbohydrate: 10, totalSugars: 6, totalFat: 2.5, sodium: 480 } },
  { n: 23, name: 'Milk, 2%', slug: 'milk_2pct', grams: 244, household: '1 cup', facts: { calories: 122, protein: 8, totalCarbohydrate: 12, totalSugars: 12, totalFat: 4.8, calcium: 293 } },
  { n: 24, name: 'Whey protein powder', slug: 'whey_protein', grams: 30, household: '1 scoop', facts: { calories: 120, protein: 24, totalCarbohydrate: 3, totalFat: 1.5 } },
]

type Meal = { n: number; name: string; slug: string; mealType: MealType; items: [food: number, servings: number][]; notes?: string }

const MEALS: Meal[] = [
  { n: 1, name: 'Oatmeal with banana', slug: 'oatmeal_banana', mealType: 'breakfast', items: [[1, 1], [2, 1]] },
  { n: 2, name: 'Eggs and toast', slug: 'eggs_toast', mealType: 'breakfast', items: [[3, 2], [4, 2]] },
  { n: 3, name: 'Yogurt parfait', slug: 'yogurt_parfait', mealType: 'breakfast', items: [[5, 1], [6, 1], [7, 1]] },
  { n: 4, name: 'Peanut butter oatmeal', slug: 'peanut_butter_oatmeal', mealType: 'breakfast', items: [[1, 1], [17, 0.5], [6, 1]] },
  { n: 5, name: 'Chicken, rice and broccoli', slug: 'chicken_rice_broccoli', mealType: 'lunch', items: [[8, 1], [9, 1], [10, 1]] },
  { n: 6, name: 'Chicken salad', slug: 'chicken_salad', mealType: 'lunch', items: [[13, 1], [8, 1], [14, 1]], notes: 'Olive oil as the dressing; add vinegar or lemon.' },
  { n: 7, name: 'Black bean wrap', slug: 'black_bean_wrap', mealType: 'lunch', items: [[15, 1], [16, 1], [13, 0.5]] },
  { n: 8, name: 'Rice and bean bowl', slug: 'rice_bean_bowl', mealType: 'lunch', items: [[9, 1], [16, 1], [10, 1]] },
  { n: 9, name: 'Salmon and sweet potato', slug: 'salmon_sweet_potato', mealType: 'dinner', items: [[11, 1], [12, 1], [13, 1], [14, 0.5]] },
  { n: 10, name: 'Turkey pasta', slug: 'turkey_pasta', mealType: 'dinner', items: [[21, 1.5], [22, 1], [20, 1]] },
  { n: 11, name: 'Chicken and sweet potato', slug: 'chicken_sweet_potato', mealType: 'dinner', items: [[8, 1], [12, 1], [10, 1]] },
  { n: 12, name: 'Protein shake', slug: 'protein_shake', mealType: 'snack', items: [[24, 1], [23, 1], [2, 1]] },
  { n: 13, name: 'Apple and peanut butter', slug: 'apple_peanut_butter', mealType: 'snack', items: [[18, 1], [17, 1]] },
  { n: 14, name: 'Almonds', slug: 'almonds_snack', mealType: 'snack', items: [[19, 1]] },
]

const foodId = (n: number) => Id.of(`5a17f000-0000-4000-8000-${String(n).padStart(12, '0')}`)
const mealId = (n: number) => Id.of(`5a17f100-0000-4000-8000-${String(n).padStart(12, '0')}`)

/**
 * The starter foods as public catalog consumables. Fixed ids make publishing idempotent;
 * the publisher sends only the ones not already in the catalog (a consumable row can only
 * be changed by its creator, so re-sending another admin's row would be refused).
 */
export function starterConsumables(): Consumable[] {
  return FOODS.map(({ n, name, slug, grams, household, facts }) =>
    new Consumable({ id: foodId(n), name, slug, facts: { ...facts, servingSize: { amount: grams, unit: 'g', household } } }, { visibility: 'public' }))
}

/** The shared meal library as public templates over the starter consumables. */
export function starterMealTemplates(): MealTemplate[] {
  return MEALS.map(({ n, items, ...props }) => new MealTemplate(
    { id: mealId(n), ...props, items: items.map(([food, servings]): MealItem => ({ consumableId: foodId(food), servings })) },
    { visibility: 'public' },
  ))
}
