import { personalController } from '../../../utils/personal-controller'

/** Owner-scoped vault collection (see personalController). */
export default personalController('api::gift-idea.gift-idea', ['text', 'contactId'])
