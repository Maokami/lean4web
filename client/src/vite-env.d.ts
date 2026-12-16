/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WORKBOOK_ORIGINS?: string
}

declare module '*.svg?react' {
  import { FC, SVGProps } from 'react'
  const content: FC<SVGProps<SVGSVGElement>>
  export default content
}

declare module '*.svg' {
  const content: string
  export default content
}
