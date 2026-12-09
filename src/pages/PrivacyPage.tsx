import React from 'react'
import { useTranslation } from 'react-i18next'
import MarkdownDoc from '../components/MarkdownDoc'

// Single source of truth: public/privacy-he.md and public/privacy-en.md
const PrivacyPage: React.FC = () => {
  const { i18n } = useTranslation()
  const isRtl = i18n.language === 'he'
  return <MarkdownDoc file={isRtl ? '/privacy-he.md' : '/privacy-en.md'} isRtl={isRtl} />
}

export default PrivacyPage
