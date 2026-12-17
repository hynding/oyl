import { personalController } from '../../../utils/personal-controller'

/** Owner-scoped vault collection (see personalController). */
export default personalController('api::vault-document.vault-document', ['name', 'kind', 'expiresOn'])
