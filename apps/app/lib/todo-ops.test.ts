import { describe, expect, test } from "bun:test"

import { DEFAULT_TASK_POINTS } from "@workspace/schemas"

import { applyChoreOp } from "./chore-ops"
import { applyTodoOp } from "./todo-ops"

const add = {
  type: "add" as const,
  id: "t1",
  title: "Call the plumber",
  note: "",
  dueDate: null,
  householdId: null,
  assigneeId: null,
}

describe("task points on the device", () => {
  test("a new task has the points that were chosen", () => {
    const [task] = applyTodoOp([], { ...add, points: 50 })
    expect(task!.points).toBe(50)
  })

  test("a task added before points existed gets the default", () => {
    const [task] = applyTodoOp([], add)
    expect(task!.points).toBe(DEFAULT_TASK_POINTS)
  })

  test("changing the points keeps the rest of the task", () => {
    const tasks = applyTodoOp([], { ...add, points: 5 })
    const [changed] = applyTodoOp(tasks, {
      type: "update",
      taskId: "t1",
      change: { points: 20 },
    })
    expect(changed).toMatchObject({ points: 20, title: "Call the plumber" })
  })

  test("ticking a task off with the day it was done leaves the points alone", () => {
    const tasks = applyTodoOp([], { ...add, points: 20 })
    const [done] = applyTodoOp(tasks, {
      type: "update",
      taskId: "t1",
      change: { done: true, doneOn: "2026-11-25" },
    })
    expect(done!.points).toBe(20)
    expect(done!.doneAt).not.toBeNull()
  })
})

describe("chore points on the device", () => {
  const choreAdd = {
    type: "add" as const,
    id: "c1",
    name: "Towels",
    intervalDays: 3,
    householdId: null,
  }

  test("a new chore has the points that were chosen, or the default", () => {
    expect(applyChoreOp([], { ...choreAdd, points: 20 })[0]!.points).toBe(20)
    expect(applyChoreOp([], choreAdd)[0]!.points).toBe(DEFAULT_TASK_POINTS)
  })

  test("changing the points keeps the rest of the chore", () => {
    const chores = applyChoreOp([], choreAdd)
    const [changed] = applyChoreOp(chores, {
      type: "update",
      choreId: "c1",
      change: { points: 50 },
    })
    expect(changed).toMatchObject({ points: 50, name: "Towels", intervalDays: 3 })
  })
})
