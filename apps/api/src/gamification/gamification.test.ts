import { beforeEach, describe, expect, test } from "bun:test"

// `createApp` comes first on purpose: it adds `.openapi()` to Zod, which the schemas need.
import { createApp } from "../app.js"
import type {
  Challenge,
  Chore,
  GamificationSummary,
  Task,
} from "@workspace/schemas"
import { client, createTestDb, testEnv } from "../test-helpers.js"

let api: ReturnType<typeof client>
let olivia: string

async function body<T>(res: Response) {
  return (await res.json()) as T
}

const put = (path: string, cookie: string, data: object) =>
  api.request("PUT", path, cookie, data)
const patch = (path: string, cookie: string, data: object) =>
  api.request("PATCH", path, cookie, data)

async function summary(cookie = olivia, today = "2026-11-25") {
  const res = await api.get(`/api/gamification?today=${today}`, cookie)
  expect(res.status).toBe(200)
  return body<GamificationSummary>(res)
}

const switchOn = (cookie = olivia, householdIds?: string[]) =>
  put("/api/gamification/settings", cookie, { enabled: true, householdIds })

async function addTask(extra: object = {}, cookie = olivia) {
  const res = await api.post("/api/tasks", cookie, { title: "Call", ...extra })
  expect(res.status).toBe(201)
  return (await body<{ task: Task }>(res)).task
}

async function addChore(extra: object = {}, cookie = olivia) {
  const res = await api.post("/api/chores", cookie, {
    name: "Towels",
    intervalDays: 3,
    ...extra,
  })
  expect(res.status).toBe(201)
  return (await body<{ chore: Chore }>(res)).chore
}

async function household(owner: string) {
  const res = await api.post("/api/households", owner, { name: "Home" })
  expect(res.status).toBe(201)
  const id = (await body<{ household: { id: string } }>(res)).household.id
  const member = await api.signUp("Sam")
  const invite = await api.post(`/api/households/${id}/invites`, owner)
  const { invite: link } = await body<{ invite: { id: string } }>(invite)
  await api.post(`/api/invites/${link.id}/accept`, member)
  return { id, member }
}

const challengeInput = {
  title: "Clean week",
  targetPoints: 30,
  startDate: "2026-11-23",
  endDate: "2026-11-29",
  reward: "Pizza night",
}

beforeEach(async () => {
  api = client(createApp(await createTestDb(), testEnv))
  olivia = await api.signUp("Olivia")
})

describe("settings", () => {
  test("need a signed-in user", async () => {
    expect((await api.get("/api/gamification?today=2026-11-25")).status).toBe(401)
    expect((await put("/api/gamification/settings", "", {})).status).toBe(401)
  })

  test("Motivation is off by default", async () => {
    expect(await summary()).toMatchObject({
      enabled: false,
      householdIds: [],
      totalPoints: 0,
      level: 1,
      streak: 0,
      badges: [],
    })
  })

  test("while it is off, finishing things earns nothing", async () => {
    const task = await addTask()
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    expect((await summary()).totalPoints).toBe(0)
  })

  test("switching it on and off keeps the points and badges", async () => {
    await switchOn()
    const task = await addTask({ points: 20 })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true, doneOn: "2026-11-25" })

    await put("/api/gamification/settings", olivia, { enabled: false })
    expect(await summary()).toMatchObject({ enabled: false })

    await switchOn()
    expect(await summary()).toMatchObject({
      enabled: true,
      totalPoints: 20,
      badges: ["first_step"],
    })
  })

  test("only households the person belongs to can be chosen", async () => {
    const home = await household(olivia)
    const stranger = await api.signUp("Eve")
    const res = await switchOn(stranger, [home.id])
    expect((await body<{ householdIds: string[] }>(res)).householdIds).toEqual([])
    const mine = await switchOn(olivia, [home.id])
    expect((await body<{ householdIds: string[] }>(mine)).householdIds).toEqual([home.id])
  })

  test("switching it on without households gives personal points only", async () => {
    const res = await switchOn()
    expect(await body(res)).toEqual({ enabled: true, householdIds: [] })
  })
})

describe("task points", () => {
  test("a task has the default points, or the points that were chosen", async () => {
    expect((await addTask()).points).toBe(10)
    expect((await addTask({ points: 50 })).points).toBe(50)
  })

  test("the points must be a whole number from 1 to 100", async () => {
    for (const points of [0, -5, 101, 1_000_000, 2.5]) {
      const res = await api.post("/api/tasks", olivia, { title: "x", points })
      expect(res.status).toBe(400)
    }
    const task = await addTask()
    expect((await patch(`/api/tasks/${task.id}`, olivia, { points: 0 })).status).toBe(400)
    expect((await patch(`/api/tasks/${task.id}`, olivia, { points: 101 })).status).toBe(400)
  })

  test("finishing a task adds its points", async () => {
    await switchOn()
    const big = await addTask({ points: 20 })
    const small = await addTask({ points: 5 })
    await patch(`/api/tasks/${big.id}`, olivia, { done: true })
    expect((await summary()).totalPoints).toBe(20)
    await patch(`/api/tasks/${small.id}`, olivia, { done: true })
    expect((await summary()).totalPoints).toBe(25)
  })

  test("opening a task again and ticking it off does not add points twice", async () => {
    await switchOn()
    const task = await addTask({ points: 20 })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    await patch(`/api/tasks/${task.id}`, olivia, { done: false })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    expect((await summary()).totalPoints).toBe(20)
  })

  test("changing the points later does not change points already earned", async () => {
    await switchOn()
    const task = await addTask({ points: 20 })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    await patch(`/api/tasks/${task.id}`, olivia, { points: 100 })
    expect((await summary()).totalPoints).toBe(20)
  })

  test("deleting a finished task does not take the points away or let them be earned again", async () => {
    await switchOn()
    const task = await addTask({ points: 20 })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    await api.del(`/api/tasks/${task.id}`, olivia)
    expect((await summary()).totalPoints).toBe(20)
  })

  test("a task that was done before Motivation was on earns nothing", async () => {
    const task = await addTask({ points: 20 })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    await switchOn()
    await patch(`/api/tasks/${task.id}`, olivia, { done: false })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    // It was ticked off again while Motivation is on, so this one counts once.
    expect((await summary()).totalPoints).toBe(20)
  })
})

describe("chore points", () => {
  test("every check earns the points of the chore, once per day", async () => {
    await switchOn()
    const chore = await addChore({ points: 20 })
    expect(chore.points).toBe(20)
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: "2026-11-24" })
    expect((await summary()).totalPoints).toBe(20)
    // Undo, then check again on the same day.
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: null })
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: "2026-11-24" })
    expect((await summary()).totalPoints).toBe(20)
    // It came back and is checked on a later day.
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: "2026-11-25" })
    expect((await summary()).totalPoints).toBe(40)
  })

  test("undoing a check to an earlier day earns nothing", async () => {
    await switchOn()
    const chore = await addChore({ points: 10 })
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: "2026-11-24" })
    await patch(`/api/chores/${chore.id}`, olivia, { lastDoneOn: "2026-11-21" })
    expect((await summary()).totalPoints).toBe(10)
  })

  test("plants, pets and maintenance count like chores", async () => {
    await switchOn()
    const plant = await addChore({ kind: "plant", name: "Ficus", points: 5 })
    await patch(`/api/chores/${plant.id}`, olivia, { lastDoneOn: "2026-11-25" })
    expect((await summary()).totalPoints).toBe(5)
  })

  test("the points must be from 1 to 100", async () => {
    const res = await api.post("/api/chores", olivia, {
      name: "x",
      intervalDays: 1,
      points: 500,
    })
    expect(res.status).toBe(400)
  })
})

describe("bills", () => {
  async function bill(nextDue: string) {
    const res = await api.post("/api/money/bills", olivia, {
      title: "Rent",
      amountCents: 90000,
      repeat: "monthly",
      nextDue,
    })
    expect(res.status).toBe(201)
    return (await body<{ bill: { id: string } }>(res)).bill
  }

  test("paying on time earns points, once", async () => {
    await switchOn()
    const rent = await bill("2026-11-25")
    const pay = (expenseId: string) =>
      api.post(`/api/money/bills/${rent.id}/pay`, olivia, {
        expenseId,
        date: "2026-11-24",
      })
    expect((await pay("e1")).status).toBe(200)
    expect((await summary()).totalPoints).toBe(20)
    // The same payment sent again (a retry) adds nothing.
    await pay("e1")
    expect((await summary()).totalPoints).toBe(20)
  })

  test("paying late earns nothing", async () => {
    await switchOn()
    const rent = await bill("2026-11-20")
    await api.post(`/api/money/bills/${rent.id}/pay`, olivia, {
      expenseId: "e1",
      date: "2026-11-24",
    })
    expect((await summary()).totalPoints).toBe(0)
  })
})

describe("reported events", () => {
  const cooked = (key: string, cookie = olivia, extra: object = {}) =>
    api.post("/api/gamification/events", cookie, {
      action: "cooked",
      key,
      day: "2026-11-25",
      ...extra,
    })

  test("cooking earns the fixed points, once for the same key", async () => {
    await switchOn()
    expect(await body(await cooked("r1:2026-11-25"))).toEqual({ recorded: true })
    expect(await body(await cooked("r1:2026-11-25"))).toEqual({ recorded: false })
    expect((await summary()).totalPoints).toBe(20)
  })

  test("does nothing while Motivation is off", async () => {
    expect(await body(await cooked("r1"))).toEqual({ recorded: false })
    expect((await summary()).totalPoints).toBe(0)
  })

  test("tasks and bills cannot be reported by the app", async () => {
    await switchOn()
    const res = await api.post("/api/gamification/events", olivia, {
      action: "task",
      key: "x",
      day: "2026-11-25",
    })
    expect(res.status).toBe(400)
  })

  test("a day far in the future counts for today", async () => {
    await switchOn()
    await cooked("r1", olivia, { day: "2999-01-01" })
    const today = new Date().toISOString().slice(0, 10)
    expect((await summary(olivia, today)).doneToday).toBe(true)
  })

  test("10 cooked recipes give the cooking badge", async () => {
    await switchOn()
    for (let i = 0; i < 10; i++) await cooked(`r${i}`)
    expect((await summary()).badges).toContain("cooked_10")
  })
})

describe("level and streak", () => {
  test("points raise the level", async () => {
    await switchOn()
    for (let i = 0; i < 3; i++) {
      const task = await addTask({ points: 20 })
      await patch(`/api/tasks/${task.id}`, olivia, { done: true })
    }
    expect(await summary()).toMatchObject({
      totalPoints: 60,
      level: 2,
      levelInto: 10,
      levelSpan: 100,
    })
  })

  test("doing something on 7 days in a row gives the 7-day streak badge", async () => {
    await switchOn()
    for (let day = 19; day <= 25; day++) {
      const task = await addTask()
      await patch(`/api/tasks/${task.id}`, olivia, {
        done: true,
        doneOn: `2026-11-${day}`,
      })
    }
    const result = await summary()
    expect(result.streak).toBe(7)
    expect(result.badges).toContain("streak_7")
  })

  test("missing one day in a week keeps the streak, missing two ends it", async () => {
    await switchOn()
    // Monday, Tuesday, (Wednesday missed), Thursday.
    for (const day of ["23", "24", "26"]) {
      const task = await addTask()
      await patch(`/api/tasks/${task.id}`, olivia, {
        done: true,
        doneOn: `2026-11-${day}`,
      })
    }
    expect((await summary(olivia, "2026-11-26")).streak).toBe(3)
    expect((await summary(olivia, "2026-11-29")).streak).toBe(0)
  })
})

describe("households", () => {
  async function setup() {
    const home = await household(olivia)
    await switchOn(olivia, [home.id])
    await switchOn(home.member, [home.id])
    return home
  }

  const challenges = async (id: string, cookie: string) =>
    api.get(`/api/gamification/households/${id}/challenges`, cookie)

  async function finish(cookie: string, householdId: string | null, points: number) {
    const task = await addTask({ points, householdId }, cookie)
    await patch(`/api/tasks/${task.id}`, cookie, { done: true, doneOn: "2026-11-25" })
  }

  test("an owner can add a challenge with a target, a time frame and a reward", async () => {
    const home = await setup()
    const res = await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    expect(res.status).toBe(201)
    const { challenge } = await body<{ challenge: Challenge }>(res)
    expect(challenge).toMatchObject({
      ...challengeInput,
      householdId: home.id,
      points: 0,
      reached: false,
      rewardGivenAt: null,
    })
  })

  test("a member who is not an owner cannot add, change or delete one", async () => {
    const home = await setup()
    const path = `/api/gamification/households/${home.id}/challenges`
    expect((await api.post(path, home.member, challengeInput)).status).toBe(403)
    const created = await api.post(path, olivia, challengeInput)
    const { challenge } = await body<{ challenge: Challenge }>(created)
    const one = `/api/gamification/challenges/${challenge.id}`
    expect((await patch(one, home.member, { reward: "Cake" })).status).toBe(403)
    expect((await api.del(one, home.member)).status).toBe(403)
    expect((await api.del(one, olivia)).status).toBe(204)
  })

  test("points of members who take part add up to one shared total", async () => {
    const home = await setup()
    await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    await finish(olivia, home.id, 20)
    await finish(home.member, home.id, 5)
    const list = await body<{ challenges: Challenge[] }>(await challenges(home.id, home.member))
    expect(list.challenges[0]).toMatchObject({ points: 25, reached: false })
  })

  test("personal tasks and tasks outside the time frame do not count", async () => {
    const home = await setup()
    await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    await finish(olivia, null, 50)
    const task = await addTask({ points: 50, householdId: home.id })
    await patch(`/api/tasks/${task.id}`, olivia, { done: true, doneOn: "2026-11-20" })
    const list = await body<{ challenges: Challenge[] }>(await challenges(home.id, olivia))
    expect(list.challenges[0]!.points).toBe(0)
  })

  test("a member who opted out sees nothing and adds nothing", async () => {
    const home = await household(olivia)
    await switchOn(olivia, [home.id])
    await switchOn(home.member, []) // on, but not for this household
    await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    await finish(home.member, home.id, 50)
    expect((await challenges(home.id, home.member)).status).toBe(404)
    const list = await body<{ challenges: Challenge[] }>(await challenges(home.id, olivia))
    expect(list.challenges[0]!.points).toBe(0)
    // Their own points still count for them.
    expect((await summary(home.member)).totalPoints).toBe(50)
  })

  test("a member who switched Motivation off sees nothing", async () => {
    const home = await setup()
    await put("/api/gamification/settings", home.member, { enabled: false })
    expect((await challenges(home.id, home.member)).status).toBe(404)
  })

  test("reaching the target shows the challenge as done, and the reward can be given", async () => {
    const home = await setup()
    const created = await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    const { challenge } = await body<{ challenge: Challenge }>(created)
    const one = `/api/gamification/challenges/${challenge.id}`

    expect((await patch(one, olivia, { rewardGiven: true })).status).toBe(400)

    await finish(olivia, home.id, 20)
    await finish(home.member, home.id, 10)
    const given = await patch(one, olivia, { rewardGiven: true })
    expect(given.status).toBe(200)
    expect((await body<{ challenge: Challenge }>(given)).challenge).toMatchObject({
      reached: true,
      points: 30,
    })
    const after = await body<{ challenges: Challenge[] }>(await challenges(home.id, home.member))
    expect(after.challenges[0]!.rewardGivenAt).not.toBeNull()
  })

  test("challenges stay in their household", async () => {
    const home = await setup()
    await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      challengeInput
    )
    const stranger = await api.signUp("Eve")
    await switchOn(stranger)
    expect((await challenges(home.id, stranger)).status).toBe(404)
  })

  test("the end day must not be before the start day", async () => {
    const home = await setup()
    const res = await api.post(
      `/api/gamification/households/${home.id}/challenges`,
      olivia,
      { ...challengeInput, startDate: "2026-11-29", endDate: "2026-11-23" }
    )
    expect(res.status).toBe(400)
  })
})
