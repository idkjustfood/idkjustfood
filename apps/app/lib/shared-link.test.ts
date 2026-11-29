import { describe, expect, test } from "bun:test"

import { linkFromShare, methodForLink } from "./shared-link"

describe("linkFromShare", () => {
  test("uses the address the other app found", () => {
    expect(
      linkFromShare({ webUrl: "https://www.instagram.com/reel/Cabc123/?igsh=x" })
    ).toBe("https://www.instagram.com/reel/Cabc123/?igsh=x")
  })

  test("finds the address in shared text", () => {
    expect(
      linkFromShare({
        text: "Look at this reel https://www.instagram.com/reel/Cabc123/ so good",
      })
    ).toBe("https://www.instagram.com/reel/Cabc123/")
  })

  test("drops the punctuation of a sentence", () => {
    expect(linkFromShare({ text: "Try (https://example.com/pasta)." })).toBe(
      "https://example.com/pasta"
    )
    expect(linkFromShare({ text: "https://example.com/pasta," })).toBe(
      "https://example.com/pasta"
    )
  })

  test("prefers the found address over the text", () => {
    expect(
      linkFromShare({
        webUrl: "https://a.example/one",
        text: "https://b.example/two",
      })
    ).toBe("https://a.example/one")
  })

  test("is null when there is no address", () => {
    expect(linkFromShare({})).toBeNull()
    expect(linkFromShare({ webUrl: null, text: null })).toBeNull()
    expect(linkFromShare({ text: "just some words, no link" })).toBeNull()
    expect(linkFromShare({ text: "ftp://example.com/file" })).toBeNull()
  })
})

describe("methodForLink", () => {
  test("video platforms are read as videos", () => {
    for (const link of [
      "https://www.instagram.com/reel/Cabc123/",
      "https://instagr.am/reel/Cabc123/",
      "https://vm.tiktok.com/ZM123/",
      "https://www.youtube.com/shorts/abc",
      "https://youtu.be/abc",
    ]) {
      expect(methodForLink(link)).toBe("video")
    }
  })

  test("everything else is a website", () => {
    expect(methodForLink("https://example-kitchen.com/salmon-traybake")).toBe(
      "website"
    )
    expect(methodForLink("https://notinstagram.com/reel/1")).toBe("website")
  })
})
