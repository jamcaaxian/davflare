/**
 * Loads every feature's registrations (file actions, palette commands) exactly once.
 * Each feature owns its `register.ts`; add a line here only when a new feature folder appears.
 */
import "./auth/register"
import "./files/register"
import "./media/register"
import "./transfers/register"
import "./shares/register"
import "./requests/register"
import "./images/register"
import "./paste/register"
import "./trash/register"
import "./sites/register"
import "./settings/register"
import "./playground/register"
import "./search/register"
