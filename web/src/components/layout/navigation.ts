import { House, BookOpen, CalendarDays, ShoppingBasket, Archive, NotebookPen } from "lucide-react"

export const navItems = [
  { href: "/dashboard", label: "Today", icon: House },
  { href: "/recipes", label: "Recipes", icon: BookOpen },
  { href: "/planner", label: "Planner", icon: CalendarDays },
  { href: "/shopping", label: "Shopping", icon: ShoppingBasket },
  { href: "/pantry", label: "Pantry", icon: Archive },
  { href: "/journal", label: "Journal", icon: NotebookPen },
] as const
