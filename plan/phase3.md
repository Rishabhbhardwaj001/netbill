Phase 3 focuses on the **Financial UX & Growth Analytics**. This is the final layer where you translate complex backend logic into a seamless user experience and high-level business intelligence.

### Phase 3: Financial UX & Growth Analytics

#### 1. User-Facing Billing Dashboard (React)

The frontend must provide users with full transparency and control over their financial commitment.

* 
**Plan Visibility:** Build an interface where users can view their current active plan and the specific features (like screen count) it provides.


* 
**Cycle Transparency:** Clearly display the "next billing date" based on the `currentPeriodEnd` timestamp from your database.


* 
**Invoice Access:** Implement a feature to allow users to download historical PDF invoices for their records.


* 
*Implementation Note:* Use the `jspdf` library to generate these documents on the fly using data from your **Invoices** collection.





#### 2. The Upgrade/Downgrade Flow (Proration Logic)

This is a sophisticated "System Design" feature that demonstrates your ability to handle mid-cycle data changes.

* 
**The Transition Logic:** When a user switches plans mid-month, the system must calculate the price difference for the remaining days in the cycle.


* 
**Mathematical Consistency:** Use the following proration formula to ensure the user is billed accurately:



$$\text{Prorated Credit} = \frac{\text{Days Remaining}}{\text{Total Days in Month}} \times (\text{New Plan Price} - \text{Old Plan Price})$$


* 
**Immediate Sync:** Upon a successful upgrade, the system must immediately update the `planId` in the **Subscription** collection and adjust the `currentPeriodEnd` if the billing cycle length changes.



#### 3. Admin Growth Analytics (MongoDB Aggregation)

To prove the project's scalability, you must implement backend logic that aggregates raw data into actionable business metrics.

* 
**Monthly Recurring Revenue (MRR):** Use the MongoDB Aggregation Pipeline to sum the `price` of all `active` subscriptions.


* 
**Churn Rate Calculation:** Analyze the **Subscriptions** collection to compare the number of canceled versus active accounts over a specific period.


* 
**Revenue Dashboard:** Create a protected admin view that visualizes these metrics, proving you can manage large-scale data sets for business intelligence.



#### 4. Audit Trails & Historical Logging

A robust billing system must be "audit-ready" to handle disputes or financial reporting.

* 
**Invoice Logging:** Every payment attempt—regardless of success or failure—must be logged in the **Invoices** collection.


* 
**Historical Accuracy:** Ensure these logs are immutable, providing a permanent record of every financial transaction tied to a `subscriptionId`.


