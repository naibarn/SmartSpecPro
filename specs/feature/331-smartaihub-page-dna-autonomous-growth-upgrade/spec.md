---
spec_id: 331
semantic_id: smartaihub.page-dna-autonomous-growth-upgrade
title: Page DNA & Autonomous Growth Intelligence Upgrade
revision: R1.0
date: 2026-12-13
status: DEVELOPMENT_AUTHORIZED
scope: SmartAIHub existing Social Growth module at /social/growth
primary_owner: Additive upgrade over existing Meta analytics, Social Growth, Marketplace, Auto Review, vertical drama, affiliate, worker and UI systems
implementation_style: Reuse existing infrastructure; data-grounded and non-blocking; DEV scope only
---

# SPEC — Page DNA & Autonomous Growth Intelligence Upgrade

## Target

SmartAIHub Existing Social Growth Module

Route: `/social/growth`

## 1. Objective

ตรวจสอบและปรับปรุง Page DNA Analytics, Product Recommendation, Keyword Discovery และ Daily Content Planning ที่มีอยู่ ให้เปลี่ยนจากการวิเคราะห์ความถี่ของเนื้อหาที่เคยผลิต ไปสู่ระบบวิเคราะห์ประสิทธิภาพและวางกลยุทธ์การเติบโตจากข้อมูลจริง

ระบบต้องสามารถเรียนรู้จาก Audience Response ไม่ใช่เพียง Production History

ใช้ Existing Infrastructure ให้มากที่สุด ไม่สร้าง Analytics Module ใหม่ที่ซ้ำซ้อน และไม่เพิ่ม Blocking Guard ที่ไม่จำเป็น

## 2. Observed Problems

จากหน้าจอปัจจุบันพบประเด็นที่ต้องตรวจสอบดังนี้

- ระบบแสดงโพสต์ในช่วงวิเคราะห์ 108 รายการ แต่มี Performance Snapshot เพียง 27 รายการ
- Snapshot อายุโพสต์ 1 วัน ครอบคลุม 16 จาก 91 รายการ
- Snapshot อายุโพสต์ 7 วัน ครอบคลุม 24 จาก 69 รายการ
- Page DNA แสดงความเชื่อมั่น High แม้ข้อมูลระดับโพสต์ยังไม่ครบ
- การแนะนำสินค้าอาศัยแฮชแท็ก 10 อันดับแรกตามจำนวนโพสต์
- ไม่ได้แสดงความสัมพันธ์ระหว่าง Hashtag Frequency กับ Content Performance อย่างชัดเจน
- คำค้นสินค้า คำค้นเนื้อหา และ Publishing Hashtag ถูกนำมาแนะนำร่วมกัน
- แผนประจำวันที่ 14–16 ธันวาคม 2026 แนะนำสินค้ากลุ่มดูแลเส้นผมทั้งหมด
- Creative Strategy ของทั้งสามรายการเป็น problem_solution
- ยังไม่เห็นการวิเคราะห์ตัวละคร ละคร Knowledge Format หรือ Product Integration Strategy
- ยังไม่เห็นการวิเคราะห์ Audience Growth แยกจาก Commerce Conversion

ให้ตรวจสอบ Source Code และ Runtime เพื่อยืนยัน Root Cause จริง ห้ามสรุปจากภาพหน้าจอเพียงอย่างเดียว

## 3. Audit Existing Implementation

ตรวจสอบระบบเดิมทั้งหมด ได้แก่

- Facebook Graph API Client
- API Version และ Permissions
- Page Insights Sync
- Post Discovery และ Pagination
- Post Insights Sync
- Reel / Video Insights Sync
- Facebook Post ID / Video ID Mapping
- Worker Jobs
- Scheduled Analytics Collection
- Analytics Snapshot Storage
- Metric Normalization
- Page DNA Generation
- Hashtag Extraction
- Product Keyword AI Skill
- Product Recommendation
- Daily Content Planner
- Auto Review Integration
- Vertical Drama Integration
- Affiliate Data Integration
- Existing Frontend

ตรวจสอบว่าเหตุใด Post Performance Coverage จึงยังต่ำ

แยกสาเหตุเป็น API Unsupported, Permission, ID Mapping, Pagination, Worker Failure, Rate Limit, Historical Data Availability หรือปัจจัยอื่นที่พบจริง

หลัง Audit ให้ดำเนินการแก้ไขต่อทันที

## 4. Graph API Metric Capability Registry

ตรวจสอบ Metrics ตาม Graph API Version ที่ระบบใช้งานจริง

ตรวจสอบ Endpoint อย่างน้อย:

- `/{page-id}/insights`
- `/{page-id}/posts`
- `/{post-id}/insights`
- `/{video-id}/video_insights`
- `/{post-id}/comments`

ตรวจสอบ Metrics สำหรับ Reels:

- `fb_reels_total_plays`
- `blue_reels_play_count`
- `fb_reels_replay_count`
- `post_video_avg_time_watched`
- `post_video_view_time`
- `post_video_followers`
- `post_video_retention_graph`
- `post_video_social_actions`
- `post_video_likes_by_reaction_type`

ตรวจสอบ Metrics ระดับโพสต์:

- `post_media_view`
- `post_total_media_view_unique`
- `post_reactions_by_type_total`
- Available follower/non-follower breakdown
- Available organic/paid breakdown
- Available click metrics
- Available share/comment metrics

รายการข้างต้นเป็น Candidate Metrics จากเอกสาร Meta ไม่ใช่การยืนยันว่า Access Token ปัจจุบันสามารถเรียกได้ทั้งหมด

สร้างหรือปรับ Metric Registry ให้รองรับ:

- API version
- Endpoint
- Metric name
- Metric definition
- Unit
- Period
- Supported content types
- Permission requirements
- Availability status
- Last successful collection
- API error
- Deprecation status

ตรวจสอบการเปลี่ยนแปลง Metrics ของ Meta โดยเฉพาะรายการที่ถูกยกเลิกในปี 2026

ไม่ให้ Metric ที่ไม่รองรับเพียงรายการเดียวทำให้การดึงข้อมูลทั้งหมดล้มเหลว

ใช้ Batch, Pagination, Retry และ Rate Limit Handling ตาม Infrastructure เดิม

## 5. Analytics Coverage Recovery

เพิ่มความสามารถในการค้นหาและดึง Performance ของโพสต์ย้อนหลังที่ยังไม่มีข้อมูล

ตรวจสอบโพสต์ย้อนหลัง 30, 60 และ 90 วันตามข้อมูลที่ API อนุญาต

ตั้งเป้าหมายให้ดึงข้อมูลโพสต์และ Metrics ที่รองรับได้ครอบคลุมอย่างน้อย 95% ของ eligible posts โดยรายงานข้อยกเว้นที่ตรวจสอบได้

แยกข้อมูลออกเป็น:

- Valid value
- True zero
- Missing
- Unsupported
- Permission denied
- Pending
- Collection failed

ห้ามแทน Missing ด้วย Zero

ให้แยก Current Lifetime Metrics ออกจาก Historical Age Snapshots

ห้ามนำยอด Lifetime ปัจจุบันไปสร้าง Snapshot ย้อนหลังปลอมว่าเป็นยอดเมื่อโพสต์อายุ 1 วันหรือ 7 วัน

สำหรับโพสต์ใหม่ ให้เก็บ Snapshot ตามช่วงอายุที่เหมาะสม เช่น 1, 6, 24, 72 ชั่วโมง และ 7, 14, 30 วัน โดยใช้ Adaptive Scheduling ตามต้นทุนและ Rate Limit

รักษา Raw API Evidence และ Metric Provenance ตามความเหมาะสม

## 6. Facebook Export Import

เพิ่มหรือปรับความสามารถในการ Import CSV ที่ Export จาก Facebook Professional Dashboard / Meta Business Suite

รองรับ:

- Post ID
- Video ID หากมี
- Permalink
- Publish timestamp
- Content type
- Duration
- Views
- Viewers / Reach
- Reactions
- Comments
- Shares
- Saves
- Watch time
- Average watch time
- Follows
- Revenue

ใช้ข้อมูล CSV เป็น Supplemental Data Source และ Reconciliation Source

ไม่รวม Metrics ที่มีนิยามแตกต่างกันโดยอัตโนมัติ

ทำ Deduplication และ Identity Matching

บันทึก Import Date, Source, Metric Period และ Original Timezone

## 7. Page Strategy Profile

เพิ่มหรือปรับ Page Strategy Profile เพื่อบันทึกเจตนาและแนวคิดของเจ้าของช่อง

แยก Declared Identity ออกจาก Observed Content Pattern

รองรับ:

- Page identity
- Channel concept
- Primary audience
- Content objectives
- Growth objectives
- Commerce objectives
- Brand voice
- Drama Universe
- Preferred presentation styles
- Preferred content types
- Content mix preferences
- Natural product integration
- Growth/commerce weighting
- Owner instructions

ตัวอย่างเพจเรื่องดีมาเล่า:

เป็นช่องละครแนวตั้ง ใช้ละครสร้างฐานผู้ชมและความผูกพันต่อตัวละคร แล้วใช้ตัวละคร ฉาก เสื้อผ้า บุคลิก และบรรยากาศจากละครเดิมมาสร้าง Drama Tips & Knowledge, Entertainment Commerce และ Product Tie-in เพื่อสนับสนุน Product Basket Click และ Affiliate Conversion

ไม่เน้นการนั่งพูดขายสินค้า ราคา และโปรโมชั่นหน้ากล้อง

AI ต้องใช้ข้อมูลนี้ในการวิเคราะห์และวางแผน

ไม่เปลี่ยน Identity ของช่องเพียงเพราะพบว่ามีการโพสต์สินค้าหมวดใดบ่อย

## 8. Multi-dimensional Page DNA

ปรับ Page DNA ให้ประกอบด้วย:

1. Identity DNA
2. Content DNA
3. Audience DNA
4. Performance DNA
5. Commerce DNA

แต่ละมิติต้องมีข้อมูลหลักฐาน ขอบเขตเวลา Coverage และ Confidence ของตนเอง

ไม่ใช้ Confidence รวมเพียงค่าเดียว

หาก Commerce Data ยังไม่มี ให้แสดง Unknown ไม่อนุมานยอดขายจากยอดดู

## 9. Unified Content Metadata

เชื่อมโพสต์ Facebook กับข้อมูลการผลิตใน SmartAIHub

ตรวจสอบระบบเดิมก่อนเพิ่ม Data Contract

รองรับข้อมูล:

- Content ID
- Facebook Post ID
- Facebook Video ID
- Auto Review Run ID
- Vertical Drama Series ID
- Drama Episode ID
- Character IDs
- Character Pair
- Wardrobe Reference
- Location Reference
- Product IDs
- Product Category
- Content Mode
- Presentation Style
- Knowledge Format
- Narrative Pattern
- Emotional Tone
- Hook Type
- Script
- Storyboard
- Scene Timeline
- Product Integration Strategy
- Product Exposure Level
- Video Model
- Duration
- Caption
- Hashtags
- Publish Time
- Production Cost
- Experiment ID

สำหรับโพสต์ภายนอกที่ไม่ได้ผลิตจากระบบ ให้ใช้ Caption, Thumbnail, Transcript หรือ Media Analysis ตามข้อมูลที่มี เพื่อจำแนกเนื้อหาแบบ Best Effort

แยก Verified Metadata ออกจาก AI-inferred Metadata

ไม่สร้างข้อมูลสมมติ

## 10. Performance Intelligence

ใช้ Deterministic Analytics สำหรับคำนวณตัวเลขจริง

ให้สามารถวิเคราะห์ Performance แยกตาม:

- Content type
- Drama series
- Character
- Character pair
- Product category
- Individual product
- Emotional tone
- Narrative pattern
- Knowledge format
- Hook type
- Presentation style
- Product integration
- Duration
- Publish time
- Video model

คำนวณอย่างน้อย:

- Views per post
- Median views
- Watch time
- Average watch time
- Watch time ratio
- Retention curve หากมี
- Replays
- Share rate
- Save rate หากมี
- Audience comment rate
- Follow per 1,000 views
- Non-follower view share หากมี
- Product click rate หากมี
- Affiliate conversion หากมี
- Revenue per 1,000 views หากมี
- Production cost efficiency

แยกความคิดเห็นจากเพจเองออกจาก Audience Comments เมื่อสามารถระบุผู้แสดงความคิดเห็นได้

Watch Time Ratio ไม่ใช่ Completion Rate และอาจมากกว่า 100% เมื่อ Metric รวมการดูซ้ำ

เปรียบเทียบโพสต์ที่มีอายุและประเภทใกล้เคียงกัน

แสดง Sample Size และ Coverage ของทุกกลุ่ม

ใช้ Median และค่าการกระจายเพื่อไม่ให้คลิปที่มียอดดูสูงผิดปกติเพียงคลิปเดียวบิดเบือนผลทั้งหมด

ไม่สรุปความสัมพันธ์เชิงเหตุและผลจากข้อมูลที่เป็นเพียง Correlation

## 11. Retention-to-Scene Analysis

หาก Graph API ส่ง Retention Graph และระบบมี Scene Timeline ให้เชื่อมข้อมูลทั้งสองชุดเข้าด้วยกัน

วิเคราะห์:

- Opening hook performance
- Retention drop points
- Character dialogue segments
- Product introduction segments
- Product demonstration segments
- Knowledge delivery segments
- Story payoff
- Ending / CTA

ให้ LLM วิเคราะห์ความเป็นไปได้ว่าองค์ประกอบใดควรปรับ

ใช้ข้อมูลเพื่อปรับ Script Generator และ Storyboard Generator

ไม่ใช้เป็น Blocking Guard

## 12. Keyword Intelligence

แยก Keyword Types ออกจากกัน:

- Product Search Keyword
- Content Topic
- Knowledge Topic
- Publishing Hashtag
- Audience Interest
- Commerce Opportunity
- External Trend Keyword

Hashtag Frequency เป็นข้อมูลพฤติกรรมการผลิต ไม่ใช่ตัวแทน Audience Demand

ให้วิเคราะห์ Hashtag ร่วมกับ Performance, Sample Size, Content Type และ Page Strategy

ไม่อ้างว่า Keyword กำลังได้รับความนิยม หากไม่มี External Trend Evidence

## 13. Product Opportunity Intelligence

ปรับ Product Recommendation ให้พิจารณา:

- Page Strategy Fit
- Audience Interest Evidence
- Historical Product Performance
- Product Category Performance
- Knowledge Content Opportunity
- Drama Universe Compatibility
- Product Availability
- Commerce Performance
- Content Saturation
- Recent Production Frequency
- Opportunity for Creative Experimentation

ผลลัพธ์ต้องสามารถแนะนำ:

- เพิ่มสินค้าหมวดที่มีศักยภาพ
- ผลิตต่อในหมวดที่ทำผลงานดี
- ทดลองวิธีนำเสนอใหม่
- ลดการผลิตในหมวดที่อิ่มตัว
- ทดลองสินค้าหมวดใหม่
- สร้าง Content ที่ไม่ต้องแนบสินค้า

ไม่จัดอันดับสินค้าโดยใช้ Hashtag Frequency เป็นปัจจัยหลักเพียงอย่างเดียว

## 14. Growth Diagnostics

เพิ่มระบบวิเคราะห์อุปสรรคการเติบโต เช่น

- Low reach
- Weak opening hook
- Low retention
- Low follow conversion
- Low share/save rate
- Content saturation
- Overproduction of weak content
- Identity mismatch
- Insufficient entertainment content
- Weak product integration
- Incomplete analytics coverage
- Missing conversion data

ให้ LLM อธิบายเหตุผลพร้อมอ้างอิงตัวเลขจริงจาก Analytics Engine

แยก Observed Facts, Hypothesis และ Recommendation

## 15. Daily Page Growth Planner

ปรับ Daily Planner เดิมจาก Product-centric เป็น Page-centric

ไม่เริ่มต้นจากการกำหนดว่าจะรีวิวสินค้าใดเพียงอย่างเดียว

ให้ Planner พิจารณา:

- Page Strategy
- Current Page Health
- Recent Performance
- Content Mix
- Existing Scheduled Content
- Existing Production Jobs
- Product Opportunities
- Drama Universe
- Character Availability
- Knowledge Opportunities
- Historical Experiments
- Budget

รองรับการวางแผน:

- Vertical Drama
- Mini Drama
- Drama Companion Content
- Entertainment Commerce
- Drama Tips & Knowledge
- Generic Tips & Knowledge
- Character Lifestyle
- Product Tie-in
- Direct Review
- General Content

แผนแต่ละรายการควรมี:

- Content topic
- Content objective
- Suggested content mode
- Presentation style
- Hook
- Narrative pattern
- Product หากเกี่ยวข้อง
- Suggested character
- Drama context หากเกี่ยวข้อง
- Target duration
- Publish time
- Evidence-based rationale
- Expected production cost หากคำนวณได้
- Experiment metadata

ให้ AI สามารถแนะนำเนื้อหาที่ไม่ต้องแนบสินค้าได้

ไม่บังคับให้ทุกวันใช้ Creative Strategy หรือ Product Category เดียวกัน

## 16. Commerce Analytics

ตรวจสอบข้อมูลที่ระบบสามารถดึงได้จริงจาก Affiliate Provider และช่องทางเผยแพร่

แยก:

- Post clicks
- Link clicks
- Product basket clicks
- Affiliate clicks
- Orders
- Confirmed commission
- Revenue

ไม่ใช้ Post Clicks แทน Product Basket Clicks หากนิยามไม่ตรงกัน

ไม่รายงาน Conversion Rate หากไม่มีทั้งตัวตั้งและตัวหารที่เชื่อมโยงกันได้

หาก API ไม่รองรับ ให้รองรับ Import หรือ Integration จาก Affiliate Report ตามความเหมาะสม

## 17. Continuous Learning

ให้ระบบเรียนรู้จากผลหลังเผยแพร่

รองรับ:

- 24-hour evaluation
- 72-hour evaluation
- 7-day evaluation
- Weekly strategy review
- Content experiment analysis
- Product category performance update
- Creative format performance update

ใช้ผลวิเคราะห์เพื่อสร้าง Daily Plan ครั้งถัดไป

รักษาพื้นที่สำหรับทดลองหัวข้อและรูปแบบใหม่ ไม่ผลิตเฉพาะสิ่งที่เคยทำผลงานดี

ไม่เพิ่ม Blocking Guard หรือ Hard-coded Creative Restrictions

## 18. UI/UX Upgrade

ปรับหน้า `/social/growth` เดิมให้แสดงข้อมูลที่นำไปตัดสินใจได้

จัดกลุ่มหน้าจอเป็น:

- Growth Overview
- Page Strategy & DNA
- Content Performance
- Audience Intelligence
- Drama & Character Performance
- Product & Keyword Intelligence
- Growth Recommendations
- Daily Content Plan
- Experiments
- Automation
- Data Health

สามารถใช้ Navigation เดิมและปรับโครงสร้างตามความเหมาะสม

Dashboard ต้องแสดง:

- สิ่งที่ทำงานได้ดี
- สิ่งที่ยังทำงานได้ไม่ดี
- เหตุผลที่ควรปรับ
- โอกาสใหม่
- ข้อมูลที่ยังขาด
- แผนงานที่สามารถนำไปปฏิบัติได้

ไม่แสดงเพียงตารางข้อมูลดิบหรือรายการแฮชแท็กเรียงตามจำนวน

## 19. Real Data Acceptance Test

ใช้เพจเรื่องดีมาเล่าเป็นกรณีทดสอบจริง

ใช้ Facebook API Data, Facebook Export CSV และ SmartAIHub Production Metadata ที่เข้าถึงได้

ตรวจสอบว่าระบบสามารถ:

- แยกละครออกจากคลิปรีวิวสินค้า
- วิเคราะห์ผลการสร้างผู้ติดตามแยกตามประเภทเนื้อหา
- ตรวจพบกรณีผลิตสินค้าหมวดหนึ่งบ่อยแต่ Performance ต่ำ
- ไม่สรุปว่าโพสต์บ่อยเท่ากับผู้ชมสนใจ
- แนะนำการปรับ Content Mix
- รักษา Drama Universe Identity
- เสนอ Drama Tips & Knowledge
- เสนอ Entertainment Commerce
- เสนอเนื้อหาที่ไม่ขายสินค้า
- แยก Product Search Keyword ออกจาก Content Keyword
- สร้างแผนงานที่มีเหตุผลอ้างอิงข้อมูลจริง
- รายงานข้อมูลที่ยังไม่ครบโดยไม่สร้าง Metrics สมมติ

เปรียบเทียบผลวิเคราะห์กับ Facebook Dashboard และ CSV โดยใช้ Metric Definition และช่วงเวลาเดียวกันเท่าที่ทำได้

## 20. Execution

ให้ดำเนินการ Audit → Implement → Test → DEV Deploy → Runtime Verification

Reuse Existing Services, Workers, Database, Skills และ UI ให้มากที่สุด

อนุญาตให้แก้ไข Code, Data Flow, Schema, Prompt, Worker Scheduling และ UI ตามความจำเป็นภายใน DEV Scope

ตรวจสอบ Environment Mapping ปัจจุบันก่อน Deploy

ไม่หยุดเพียงการจัดทำรายงาน Audit

ไม่เผยแพร่ Social Media จริงเพื่อทดสอบโดยไม่จำเป็น

ไม่เพิ่ม Blocking Guard ใหม่เพื่อบังคับคำแนะนำเชิงสร้างสรรค์

## 21. Final Delivery Evidence

รายงาน:

- Root Cause
- Graph API Capability Matrix
- Raw API Verification
- Analytics Coverage ก่อนและหลัง
- Metric Mapping
- CSV Reconciliation
- Content Metadata Coverage
- Page Strategy Profile
- Performance Analysis
- Product Recommendation ก่อนและหลัง
- Daily Growth Plan ก่อนและหลัง
- Source Code Changes
- Tests
- Commit ID
- DEV Deployment
- Runtime Evidence
- Remaining Limitations

แยก PASS, PARTIAL, FAIL, BLOCKED และ NOT TESTED

ไม่รายงานว่าระบบวิเคราะห์การเติบโตได้สมบูรณ์เพียงเพราะ API ส่งข้อมูลสำเร็จ

## Final Objective

เปลี่ยน SmartAIHub Social Growth จากระบบรวบรวมสถิติและแนะนำสินค้าจากประวัติการโพสต์ ไปเป็น Autonomous Page Growth Intelligence ที่เข้าใจตัวตนของช่อง เรียนรู้จากพฤติกรรมผู้ชม วิเคราะห์ผลการผลิตจริง ค้นหาโอกาสใหม่ และสร้างแผนเนื้อหาที่สนับสนุนทั้ง Audience Growth และ Commerce Conversion อย่างต่อเนื่อง

## Normative Requirements

- The system SHALL inventory Meta metrics by API version, endpoint, unit, period, supported content type, permissions, availability, last successful collection, API error, and deprecation status. One unsupported metric SHALL NOT fail unrelated metrics.
- The system SHALL paginate Page post discovery, reconcile Facebook post and video identities, and report post-performance coverage with eligible denominators and actionable exception states.
- The system SHALL preserve missing values as missing, distinguish true zero from unavailable or failed collection, and keep current lifetime metrics separate from observed post-age snapshots. It SHALL NOT fabricate historical snapshots from current lifetime totals.
- The system SHALL support import and reconciliation of Facebook Professional Dashboard or Meta Business Suite CSV exports with stable identity matching, deduplication, import provenance, metric period, and original timezone; unlike metric definitions SHALL remain separate.
- Page DNA SHALL expose Identity, Content, Audience, Performance, and Commerce dimensions with independent evidence windows, coverage, and confidence. Declared Page Strategy SHALL remain separate from observed patterns, and unknown commerce data SHALL remain unknown.
- Content metadata SHALL join Facebook posts to verified SmartAIHub production and publishing records where linkable, distinguish verified from inferred fields, and leave unsupported attribution unknown.
- Deterministic analytics SHALL compute supported performance metrics using comparable age windows and robust distributions, expose each group’s sample size and coverage, and avoid causal claims from correlation. System-authored comments SHALL be excluded when their authorship can be identified.
- Video and production analysis SHALL connect retention evidence to scene timelines only when both sources exist, and its recommendations SHALL remain advisory.
- Keyword intelligence SHALL separate product-search terms, content topics, knowledge topics, publishing hashtags, audience interests, commerce opportunities, and externally evidenced trends. Hashtag frequency SHALL NOT stand in for audience demand.
- Product opportunities SHALL combine strategy fit, audience and performance evidence, availability, saturation, production history, and experimentation opportunities; recommendations SHALL include non-commerce content when useful.
- Growth diagnostics SHALL distinguish observed facts, hypotheses, and recommendations and cite deterministic analytics values. Daily planning SHALL be Page-centric, support the listed drama, knowledge, entertainment, commerce, review, and generic content modes, and SHALL NOT require every recommendation to include a product.
- Commerce analytics SHALL keep post clicks, link clicks, basket clicks, affiliate clicks, orders, confirmed commission, and revenue distinct; rates SHALL be omitted unless linked numerator and denominator evidence exists.
- Continuous learning SHALL evaluate supported 24-hour, 72-hour, 7-day, and weekly outcomes, use results in later plans, and preserve room for new experiments without adding blocking creative guards.
- The existing `/social/growth` UI SHALL surface performance, data health, evidence gaps, opportunity rationale, strategy, and actionable daily plans in Thai and English using existing infrastructure.
- DEV acceptance SHALL reconcile source API data, available CSV exports, and verified production metadata for the target Page; implementation SHALL be tested and deployed only to the mapped `legacy-debian-dev` environment and SHALL NOT publish social content or create paid media to test.
