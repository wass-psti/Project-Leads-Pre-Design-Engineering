import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-accent text-white hover:bg-[#194f9d]",
        secondary: "border border-line bg-panel text-ink hover:bg-background",
        ghost: "text-ink hover:bg-background",
        outline: "border border-line bg-transparent text-ink hover:bg-accent-background"
      },
      size: {
        default: "min-h-11",
        sm: "min-h-10 px-3 text-xs",
        lg: "min-h-12 px-5",
        icon: "size-11 px-0"
      }
    },
    defaultVariants: { variant: "default", size: "default" }
  }
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({
  asChild = false,
  className,
  size,
  variant,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={cn(buttonVariants({ className, size, variant }))}
      {...props}
    />
  );
}
