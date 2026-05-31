Phase 2 shifts the project from static data definitions to the **Real-Time Engine**, where the system acts as the "source of truth" for access control. This phase ensures your database dynamically responds to external payment events and enforces complex concurrency constraints.

### Phase 2: The Real-Time Engine & Concurrency

#### 1. Stripe Webhook Integration (Automated State Management)

To maintain data integrity without manual intervention, you must establish a secure communication line between your backend and Stripe.

* 
**Webhook Listener:** Set up a dedicated endpoint in your Node.js backend to listen for asynchronous Stripe events.


* 
**Automated Transitions:** Use these events to flip database statuses—for example, moving a record from `incomplete` to `active` upon successful initial payment.


* 
**Failure Handling:** If a recurring payment fails or a credit card expires, the listener should automatically update the subscription status to `past_due`.



#### 2. The "Check" Middleware (Subscription Validation)

This is the security gatekeeper that runs every time a user attempts to access content.

* 
**Pre-Playback Verification:** Create a function that executes before a user can click "Play".


* 
**Status Validation:** The middleware must verify that the user's subscription status is strictly `active`.


* 
**Time-Based Access:** It also checks that the `currentPeriodEnd` timestamp is still in the future, ensuring the current billing cycle has not lapsed.



#### 3. Concurrency Logic (Active Screen Management)

Solving the "Active Screens" problem is a classic SDE challenge that demonstrates your ability to manage state and complex constraints.

* 
**Session Tracking:** Use the `activeSessionIds` array in the **Users** collection to track every unique stream currently open.


* 
**Constraint Checking:** Whenever a new video stream is requested, the system must perform a relational check: `user.activeSessionIds.length < plan.maxScreens`.


* 
**Enforcement:** If the limit is reached, the system must block the new session request.


* 
**Interactive Management:** You can implement logic to either deny the request or prompt the user to "kick" an existing session from another device to free up a slot.



#### 4. System Design Edge Cases

This phase proves your "System Design" mindset by handling scenarios where data must remain consistent despite external failures.

* 
**State Recovery:** Ensure the system can handle payment interruptions, such as a user's internet cutting out during a transaction, by using the webhook to reconcile the final state.


* 
**Concurrency Accuracy:** Logic must be robust enough to handle rapid-fire requests that might attempt to bypass the `maxScreens` limit.

