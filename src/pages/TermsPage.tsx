import React from 'react'
import { useTranslation } from 'react-i18next'
import MarkdownDoc from '../components/MarkdownDoc'

// Single source of truth: public/terms-he.md and public/terms-en.md
const TermsPage: React.FC = () => {
  const { i18n } = useTranslation()
  const isRtl = i18n.language === 'he'
  return <MarkdownDoc file={isRtl ? '/terms-he.md' : '/terms-en.md'} isRtl={isRtl} />
}

export default TermsPage
