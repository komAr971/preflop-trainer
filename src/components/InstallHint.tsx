import { useTranslation } from 'react-i18next'

interface Props {
  ios: boolean
  standalone: boolean
}

/** iOS has no install prompt: explain the Share menu. Hidden once installed and on other devices. */
export function InstallHint({ ios, standalone }: Props) {
  const { t } = useTranslation()
  if (!ios || standalone) return null
  return (
    <section data-testid="install-hint" aria-labelledby="install-title">
      <h2 id="install-title">{t('install.title')}</h2>
      <ol className="install-steps">
        <li>{t('install.share')}</li>
        <li>{t('install.add')}</li>
        <li>{t('install.signIn')}</li>
      </ol>
    </section>
  )
}
