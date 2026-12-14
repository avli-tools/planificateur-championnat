import { createContext, useContext } from "react"

/** Vrai pendant un calcul : la saison est en lecture seule. `<fieldset disabled>` ne suffit pas,
 *  car les cases, interrupteurs, boutons radio et listes de Base UI ne sont pas des contrôles natifs. */
export const Verrou = createContext(false)
export const useVerrou = () => useContext(Verrou)
