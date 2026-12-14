from pathlib import Path
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,PageBreak,Table,TableStyle
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
root=Path(__file__).resolve().parents[3]
for n,f in [('Body','Arial.ttf'),('Bold','Arial Bold.ttf')]:pdfmetrics.registerFont(TTFont(n,'/System/Library/Fonts/Supplemental/'+f))
pdfmetrics.registerFontFamily('Body',normal='Body',bold='Bold')
ink=colors.HexColor('#172019');muted=colors.HexColor('#617064');yellow=colors.HexColor('#f5cf3b')
styles={
'b':ParagraphStyle('body',fontName='Body',fontSize=10,leading=13.6,textColor=ink,spaceAfter=7),
'h':ParagraphStyle('heading',fontName='Bold',fontSize=25,leading=30,textColor=ink,spaceAfter=16),
'q':ParagraphStyle('question',fontName='Bold',fontSize=11.1,leading=15,textColor=ink,spaceBefore=7,spaceAfter=4,keepWithNext=True),
's':ParagraphStyle('small',fontName='Body',fontSize=8.2,leading=11.5,textColor=muted,spaceAfter=6),
'box':ParagraphStyle('box',fontName='Body',fontSize=10,leading=13.6,textColor=ink,backColor=colors.HexColor('#fbf5d9'),borderPadding=10,spaceBefore=5,spaceAfter=13),
'c':ParagraphStyle('cell',fontName='Body',fontSize=9.2,leading=13,textColor=ink)}
story=[]
def p(t,s='b'):story.append(Paragraph(t,styles[s]))
def q(t,a):p(t,'q');p(a)
def start(n,title,sub):
 if n>1:story.append(PageBreak())
 p('FITVIBE / QUICK INTERVIEW PREP / '+str(n)+' OF 4','s');p(title,'h');p(sub,'s');story.append(Spacer(1,7))
def table(rows,widths):
 t=Table([[Paragraph(c,styles['c']) for c in r] for r in rows],colWidths=widths,hAlign='LEFT')
 t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),yellow),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.HexColor('#f2f5f1'),colors.white]),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9)]));story.append(t);story.append(Spacer(1,10))
start(1,'Pitch, architecture & choices','A short revision guide based on the repository. Reviewed 10 December 2026.')
p('<b>Your 30-second pitch</b><br/>FitVibe is a camera-based fitness web app that counts exercise repetitions and connects workouts to challenges, rewards and a leaderboard. TensorFlow.js runs MoveNet in the browser to detect body joints. My exercise rules interpret those joints, while Next.js APIs validate requests and store workout data in MongoDB.','box')
p('Explain the system in this order','q')
p('<b>Camera → MoveNet → joint angles → rep state machine → live feedback.</b><br/>Completed rep batches go to <b>Next.js APIs → MongoDB</b>. Redis supports leaderboard caching and request rate limits. The tracking flow does not upload camera video.')
table([['Technology','Why it fits / tradeoff'],['Next.js + React + TypeScript','UI, routing and APIs in one project; types help catch mistakes, but requests still need runtime validation.'],['TensorFlow.js + MoveNet Lightning','Local pose inference for responsive feedback. Device speed and camera quality affect results.'],['MongoDB + Mongoose','Stores users, workouts, products and purchases. Cross-document consistency needs explicit design.'],['Redis','Caches top-user results and shares rate counters. Outages require a deliberate fallback policy.'],['NextAuth + bcryptjs','Session/provider integration and password hashing. Authorization still belongs in each protected API.']],[157,330])
q('Hardest decision and rejected alternative?','The hardest decision was where to run tracking. I chose browser inference for immediate feedback and to keep video on the device. I rejected server-side video processing because it adds upload latency, compute cost and privacy concerns. The tradeoff is varied device performance and untrusted browser-reported reps.')
q('Why not microservices?','The current scope fits one modular application. Separate services would add deployment and communication complexity. I would split a service when independent scaling or isolation becomes necessary.')

start(2,'Know the exercise pipeline','The most important distinction: the model finds joints; your code counts repetitions.')
q('TensorFlow.js versus MoveNet?','TensorFlow.js is the execution runtime. MoveNet is the pretrained model. FitVibe uses SINGLEPOSE_LIGHTNING to obtain 17 body keypoints. I integrated the model; I did not train it.')
q('How does one rep get counted?','The evaluator remembers four phases: <b>start → ready → moving → middle</b>. It first finds a valid starting pose, waits for the required bend or extension, then counts only after the user returns and passes duration and movement-range checks. Holding one pose does not repeatedly count.')
table([['Exercise','Start / return','Middle','Min. range'],['Push-up','Elbows >160°','Elbows <90°','75°'],['Pull-up','Elbows >160°','Elbows <50°','115°'],['Squat','Knees >160°','Knees <90°','75°'],['Shoulder press','Elbows <110°','Elbows >150°','45°'],['Bicep curl','Elbows >150°','Elbows <50°','105°']],[124,134,134,95])
p('Current rules require both sides. Minimum duration: 0.6 seconds. Maximum: 12 seconds, or 15 for pull-ups. These are tracking thresholds, not personalized or clinical form standards.','s')
q('How are angles and failed reps explained?','An elbow angle uses shoulder, elbow and wrist; a knee angle uses hip, knee and ankle. Required landmarks must have confidence at least 0.4. The evaluator reports the specific failed check: poor visibility, missing start, shallow movement, incomplete return, insufficient range or implausible duration. It does not measure muscle activation.')
q('What about different users and camera angles?','Current thresholds are fixed. Angles tolerate uniform resizing, but not every camera viewpoint. My proposed improvement is guided camera setup, confidence checks, bounded user calibration and stable side selection for suitable views. I would validate changes on diverse labeled movement sequences.')
q('How would you improve reliability?','Add a tracking-loss reset, stable-frame dwell checks, per-side range checks and measured smoothing. Keep model/rule versions with workouts. Compare false counts and missed valid reps before expanding the exercise list.')
p('<b>Read these:</b> hooks/useExerciseCounter.ts → lib/pose-engine.ts → lib/pose.ts → lib/exercise-counter.ts. The camera UI and instructions are in components/dashboard/live-tracking.tsx.','box')

start(3,'Sessions, rewards & security','Explain both the existing control and the limitation it leaves.')
q('How do sessions work?','NextAuth checks credentials with bcrypt or uses Google sign-in. The configured strategy is JWT with a 30-day maximum age, managed through NextAuth cookies. Middleware gates protected navigation; APIs also call getSessionUser() to resolve the account. Current database balances, not a JWT points snapshot, authorize spending.')
q('Authentication versus authorization?','Authentication identifies the user. Authorization checks whether that user may perform the action. Workouts and purchases derive identity from the session. The purchase-email route also checks that the purchase belongs to that user.')
q('How do rewards and challenges work?','The server validates exercise and rep count and computes rewards itself. Current formula: <b>calories = reps × 5, points = reps, tokens = reps × 10</b>. Challenges sum workouts since their start and conditionally award completion tokens. Time-limit text exists, but deadline enforcement was not found in the evaluator.')
q('Are calories accurate?','The current per-rep formula is a simple heuristic, not personalized energy measurement. A proposed improvement is a versioned estimate using active duration, body mass and a documented activity-intensity assumption. Keep estimated calories separate from competitive points.')
q('Can users cheat?','Yes: an authenticated user can fabricate browser requests. Server-calculated rewards prevent choosing an arbitrary reward amount, but do not prove the reps happened. Rate limits and caps reduce abuse. Server-issued sessions, bounded timing checks and anomaly review are proposed improvements, not perfect proof.')
q('How do you avoid duplicate workouts?','MongoDB has a unique user + clientWorkoutId index. However, the current client generates a new ID on each submission attempt. A lost response can therefore cause a duplicate on retry. Create the batch ID once, persist the pending payload and reuse it until acknowledged.')
q('How do purchases avoid overspending?','The API reads the product price from MongoDB and conditionally decrements the balance only when sufficient. That debit is atomic. The following purchase-record insert is separate, so the full operation still needs a transaction and idempotency key.')
p('<b>Two real weaknesses to acknowledge:</b><br/>1. The workout route increments <b>tokens</b>, but the User schema uses <b>token</b>.<br/>2. Workout insertion and total updates are separate writes. A partial failure can leave inconsistent state. These need a dedicated fix and database integration tests.','box')
p('Code: lib/auth.ts; middleware.ts; lib/otp.ts; lib/rewards.ts; app/api/user/update/route.ts; app/api/user/purchase/route.ts.','s')

start(4,'Performance, scaling & final practice','Use these answers to handle follow-up questions without overclaiming.')
q('What did you do to reduce latency?','Removed the heavy 3D landing animation, kept home content server-rendered, removed a provider that hid content until mount, and deferred TensorFlow loading until needed. Navigation uses prefetching and a loading view. First model startup still has a cost; a skeleton improves feedback rather than making computation faster.')
q('How fast is tracking?','The loop waits 100 ms after an inference completes, so it is not guaranteed 10 FPS. Measure model-ready time, inference time and frame-to-feedback delay on target devices. Development bundle sizes are not production speed benchmarks.')
q('How would you scale it?','Browser inference distributes ML work across devices. Scale stateless app instances, use shared rate-limit state, index actual queries, reduce repeated challenge aggregations and move email to a retryable worker when justified. Keep wallet correctness in the durable database path.')
q('Why not PostgreSQL or another pose model?','PostgreSQL is a strong alternative for transaction-heavy rewards and reporting. MongoDB fits the existing document model but needs explicit consistency handling. I would compare alternative pose models using the same labeled clips and target devices rather than assume a different model is automatically better.')
q('What if Redis goes down?','Leaderboard caching falls back to the database, potentially after connection delay. Rate-limit behavior differs: some routes use local-memory fallback; workout limiting allows requests on Redis failure. Local memory is not a global limit across replicas.')
q('What tests give you confidence?','Unit tests cover angles, repetition transitions, validation, reward arithmetic and challenge rules. They do not establish camera accuracy or transactional safety. Add labeled camera evaluation and integration tests for duplicate requests, concurrent spending and failures between database writes.')
p('Your final 10-minute revision','q')
p('1. Say the pitch and draw camera → rules → API → database.<br/>2. Trace one squat through the state machine.<br/>3. Explain the browser-inference tradeoff.<br/>4. Explain session identity, server reward calculation and client-trust limits.<br/>5. Name one real bug and its regression test.<br/>6. Practice: “Current behavior is X; the limitation is Y; I would improve it with Z.”')
p('<b>Avoid these claims:</b> “I trained MoveNet”; “calories are exact”; “all users and camera angles work”; “client reps cannot be faked”; “the purchase flow is fully atomic”; or “the chart is real history.” The current daily chart contains hard-coded data.','box')
p('<b>Study map:</b> docs/PROJECT_FILE_MAP.md. Detailed companion: FitVibe-Interview-Prep-Guide.pdf. This short guide describes the inspected implementation; proposed improvements are not claims of completed work.','s')

def footer(c,d):
 c.setStrokeColor(colors.HexColor('#dbe3da'));c.line(54,39,541,39)
 c.setFont('Body',8);c.setFillColor(muted);c.drawString(54,25,'FitVibe | Interview revision | 10 December 2026');c.drawRightString(541,25,str(d.page))
out=root/'output/pdf/FitVibe-Quick-Interview-Prep.pdf'
SimpleDocTemplate(str(out),pagesize=A4,leftMargin=54,rightMargin=54,topMargin=42,bottomMargin=50,title='FitVibe - Quick Interview Prep',author='Prepared for Yatin Sharma').build(story,onFirstPage=footer,onLaterPages=footer)
from pypdf import PdfReader
r=PdfReader(out);print('Pages:',len(r.pages));print(out)
assert len(r.pages)==4
