import { Component, Event, Prop, State, h, type EventEmitter } from '@stencil/core'
import type { Signal } from '@oyl/all-of-oyl/client'
import { bindSignal } from '../../bridge/signal-state.js'
import { AUTH_ROUTES } from '../../boot/auth-routes.js'

/** Toolbar account menu: Profile (not on the sign-in pages while signed out); Log out when signed in, Sign in when not. */
@Component({ tag: 'oyl-account-menu', styleUrl: 'oyl-account-menu.css', shadow: true })
export class OylAccountMenu {
  @Prop() session!: Signal<object | null>
  /** The current route; optional (without it Profile always shows). */
  @Prop() routeSignal?: Signal<string>
  /** The user asked to log out. */
  @Event() logout!: EventEmitter<void>

  @State() signedIn = false
  @State() route = ''
  private stops: Array<() => void> = []

  connectedCallback() {
    this.stops = [bindSignal(this.session, (s) => (this.signedIn = !!s))]
    if (this.routeSignal) this.stops.push(bindSignal(this.routeSignal, (r) => (this.route = r)))
  }

  disconnectedCallback() {
    for (const stop of this.stops) stop()
    this.stops = []
  }

  render() {
    return (
      <nav aria-label="Account">
        {(this.signedIn || !AUTH_ROUTES.has(this.route)) && <a href="/profile">Profile</a>}
        {this.signedIn ? (
          <ui-button variant="ghost" data-act="logout" onClick={() => this.logout.emit()}>
            Log out
          </ui-button>
        ) : (
          <a href="/login">Sign in</a>
        )}
      </nav>
    )
  }
}
