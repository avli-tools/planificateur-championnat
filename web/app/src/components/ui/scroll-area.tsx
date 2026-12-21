"use client"

// Zone défilante de Base UI, à la manière de shadcn. Les barres sont dessinées : elles ne
// bénéficient donc pas de l'exemption des barres natives (WCAG 2.5.8). Chacune occupe une
// gouttière de 24 px réservée à côté du contenu (elle ne couvre aucune case) ; le pouce
// visible est plus fin, mais toute la largeur de la gouttière se saisit. Un clic sur la
// piste fait défiler : c'est l'alternative au glissement (2.5.7).
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area"
import { cn } from "cn"
import type { ReactNode } from "react"

type ScrollAreaProps = ScrollAreaPrimitive.Root.Props & {
  children: ReactNode
  /** Classes et propriétés de la vue, l'élément qui défile vraiment. */
  vue?: ScrollAreaPrimitive.Viewport.Props
  /** Posé sur la racine, hors de la vue : ne défile pas (des ombres de bord, par exemple). */
  decor?: ReactNode
}

function ScrollArea({ className, children, vue, decor, ...props }: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      // Les gouttières n'apparaissent que si le contenu déborde dans ce sens.
      className={cn("group/cadre relative data-[has-overflow-x]:pb-6 data-[has-overflow-y]:pr-6", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport data-slot="scroll-area-viewport" {...vue} className={cn("outline-none", vue?.className)}>
        <ScrollAreaPrimitive.Content>{children}</ScrollAreaPrimitive.Content>
      </ScrollAreaPrimitive.Viewport>
      {decor}
      <ScrollBar orientation="vertical" />
      <ScrollBar orientation="horizontal" />
      {/* Sans coin, Base UI ne raccourcit pas les barres : elles se croiseraient dans le coin. */}
      <ScrollAreaPrimitive.Corner data-slot="scroll-area-corner" />
    </ScrollAreaPrimitive.Root>
  )
}

function ScrollBar({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const verticale = orientation === "vertical"
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      // Base UI place les barres en style en ligne ; la classe ne donne que l'épaisseur.
      className={cn("flex touch-none select-none", verticale ? "w-6" : "h-6")}
    >
      <ScrollAreaPrimitive.Thumb
        data-slot="scroll-area-thumb"
        className={cn(
          // La gouttière entière se saisit ; le pouce dessiné fait 8 px.
          "relative before:absolute before:rounded-full before:bg-muted-foreground/70 hover:before:bg-muted-foreground",
          // En contraste forcé, un fond seul deviendrait Canvas sur Canvas : invisible.
          "forced-colors:before:bg-[CanvasText] forced-colors:hover:before:bg-[Highlight]",
          verticale ? "w-full before:inset-x-2 before:inset-y-1" : "h-full before:inset-x-1 before:inset-y-2"
        )}
      />
    </ScrollAreaPrimitive.Scrollbar>
  )
}

export { ScrollArea }
