      const traceList = document.getElementById("trace-list");
      const row = document.getElementById("array-row");
      const searchMarkerLayer = document.getElementById("search-marker-layer");
      const progress = document.getElementById("progress");
      const playButton = document.getElementById("play");
      const status = document.getElementById("status");
      const structureSelect = document.getElementById("structure-select");
      const linkedListSelect = document.getElementById("linked-list-select");
      const treeDemoButton = document.getElementById("tree-demo");
      const treeSelect = document.getElementById("tree-select");
      const treeTraversalSelect = document.getElementById("tree-traversal-select");
      const treeView = document.getElementById("tree-view");
      const treeSelection = document.getElementById("tree-selection");
      const structureHistories = new Map();
      const latestStructures = new Map();
      let selectedStructureId = null;
      let frames = [];
      let traceLabels = [];
      let current = 0;
      let timer = null;
      let isDebugTrace = false;
      let isStackTrace = false;
      let isQueueTrace = false;
      let isLinkedListTrace = false;
      let isTreeTrace = false;
      let treeModel = null;
      let treeSelectionInitialized = false;
      let isPlaying = false;
      let vscodeApi = null;
      let sourceCode = "";
      let sourceStartLine = 1;
      let activeSourceLine = null;
      function renderSource() {
        const code = document.getElementById("source-code");
        code.replaceChildren();
        sourceCode.split("\n").forEach((text, index) => {
          const line = document.createElement("span");
          const lineNumber = sourceStartLine + index;
          line.className = "source-line" + (lineNumber === activeSourceLine ? " active" : "");
          line.dataset.line = lineNumber;
          line.textContent = text || " ";
          code.append(line);
        });
      }
      function renderEmpty(message){
        document.querySelector(".app").classList.add("no-debug");
        document.getElementById("no-debug-state").textContent = message;
        status.textContent = message;
        row.replaceChildren();
        traceList.replaceChildren();
        structureSelect.replaceChildren();
        structureSelect.hidden = true;
        linkedListSelect.hidden = true;
        treeSelect.hidden = true;
        treeTraversalSelect.hidden = true;
        treeView.hidden = true;
        treeSelection.hidden = true;
        row.hidden = false;
        document.getElementById("step-count").textContent = "";
        document.getElementById("progress-label").textContent = "";
        progress.value = 0;
        progress.max = 0;
        document.getElementById("restart").disabled = true;
        document.getElementById("previous").disabled = true;
        playButton.disabled = true;
        document.getElementById("next").disabled = true;
      }
      function render() {
        if (!frames.length) {
          renderEmpty(status.textContent || "No debugging detected");
          return;
        }
        document.querySelector(".app").classList.remove("no-debug");
        const frame = frames[current];
        if (!isDebugTrace) {
          activeSourceLine = frame.sourceLine ?? null;
          renderSource();
        }
        treeSelect.hidden = !isTreeTrace;
        treeTraversalSelect.hidden = !isTreeTrace;
        linkedListSelect.hidden = isTreeTrace || !isLinkedListTrace;
        row.hidden = isTreeTrace;
        treeView.hidden = !isTreeTrace;
        treeSelection.hidden = !isTreeTrace;
        if (isTreeTrace) renderTree(frame);
        else {
        row.classList.toggle("stack-mode", isStackTrace);
        row.classList.toggle("queue-mode", isQueueTrace);
        row.classList.toggle("linked-list-mode", isLinkedListTrace);
        row.classList.toggle(
          "doubly-linked-mode",
          linkedListSelect.value === "doubly" || linkedListSelect.value === "circular-doubly",
        );
        row.classList.toggle("circular-linked-mode", linkedListSelect.value === "circular-singly");
        row.classList.toggle("circular-doubly-linked-mode", linkedListSelect.value === "circular-doubly");
        const existing = new Map(Array.from(row.children).map((node) => [node.dataset.key, node]));
        const previousPositions = new Map();
        existing.forEach((node, key) => {
          previousPositions.set(key, node.getBoundingClientRect());
        });
        const occurrences = new Map();
        const nextNodes = [];
        const travelingMarkers = [
          ...(Array.isArray(frame.markers) ? frame.markers : []),
          ...(!isStackTrace && !isQueueTrace
            ? ["i", "j", "k"]
              .filter((name) => Number.isInteger(frame[name]))
              .map((name) => ({ index: frame[name], label: name }))
            : []),
          ...(isStackTrace && frame.values.length
            ? [
              { index: 0, label: "TOP" },
              { index: frame.values.length - 1, label: "bottom" },
            ]
            : []),
        ];
        const usesTravelingMarkers = travelingMarkers.length > 0;

        frame.values.forEach((value, index) => {
          const valueKey = String(value);
          const occurrence = occurrences.get(valueKey) ?? 0;
          occurrences.set(valueKey, occurrence + 1);
          const key = valueKey + ":" + occurrence;
          let wrap = existing.get(key);
          const isNew = !wrap;
          if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "cell-wrap";
            wrap.dataset.key = key;
            const cell = document.createElement("div");
            cell.className = "cell";
            const label = document.createElement("span");
            label.className = "index-label";
            wrap.append(cell, label);
          }
          const markers = travelingMarkers.filter((marker) => marker.index === index);
          wrap.classList.toggle("queue-entering", isQueueTrace && isNew);
          const isActive = isStackTrace
            ? index === 0
            : markers.length > 0 || index === frame.i || index === frame.j;
          wrap.classList.toggle("active", isActive);
          wrap.classList.toggle("pointer-i", !isStackTrace && markers.length === 0 && index === frame.i);
          wrap.classList.toggle("pointer-j", !isStackTrace && markers.length === 0 && index === frame.j);
          wrap.classList.toggle("discarded", Array.isArray(frame.range) &&
            (index < frame.range[0] || index > frame.range[1]));
          wrap.classList.toggle("sorted", !isStackTrace && Array.isArray(frame.done) && frame.done.includes(index));
          let pointer = wrap.querySelector(".pointer");
          if (usesTravelingMarkers && pointer) pointer.remove();
          if (pointer && !isActive) pointer.remove();
          if (!usesTravelingMarkers && isActive && !pointer) {
            pointer = document.createElement("span");
            wrap.prepend(pointer);
          }
          if (pointer && !usesTravelingMarkers) {
            pointer.className = !isStackTrace && markers.some((marker) => marker.label === "M")
              ? "pointer secondary"
              : !isStackTrace && markers.some((marker) => marker.label === "H")
                ? "pointer high"
                : !isStackTrace && markers.some((marker) => marker.label === "R") &&
                  !markers.some((marker) => marker.label === "F")
                  ? "pointer secondary"
                : "pointer";
            pointer.textContent = isStackTrace
              ? "TOP"
              : markers.length
                ? markers.map((marker) => marker.label).join("/")
                : index === frame.j ? "j" : "i";
          }
          wrap.querySelector(".cell").textContent = value;
          const label = wrap.querySelector(".index-label");
          label.textContent = isStackTrace
            ? index === frame.values.length - 1 ? "bottom" : ""
            : isLinkedListTrace ? "node " + (index + 1) : index;
          nextNodes.push({ key, node: wrap, isNew });
        });
        nextNodes.forEach(({ node }) => row.append(node));
        const retainedNodes = new Set(nextNodes.map(({ node }) => node));
        Array.from(row.children).forEach((node) => {
          if (!retainedNodes.has(node)) node.remove();
        });
        if (isQueueTrace && frame.values.length === 0) {
          const empty = document.createElement("span");
          empty.className = "queue-empty";
          empty.textContent = "empty";
          row.append(empty);
        }
        const markerLabels = new Set(travelingMarkers.map((marker) => marker.label));
        searchMarkerLayer.querySelectorAll(".search-marker").forEach((marker) => {
          if (!markerLabels.has(marker.dataset.role)) marker.remove();
        });
        const rowPosition = row.getBoundingClientRect();
        const arrayPosition = row.parentElement.getBoundingClientRect();
        const coincidentMarkers = new Map();
        travelingMarkers.forEach((marker) => {
          const target = row.children[marker.index];
          if (!target || !["L", "M", "H", "i", "j", "k", "F", "R", "TOP", "bottom"].includes(marker.label)) return;
          let indicator = searchMarkerLayer.querySelector('[data-role="' + marker.label + '"]');
          if (!indicator) {
            indicator = document.createElement("span");
            indicator.className = "search-marker";
            indicator.dataset.role = marker.label;
            searchMarkerLayer.append(indicator);
          }
          indicator.textContent = marker.label;
          const targetPosition = target.getBoundingClientRect();
          const collision = coincidentMarkers.get(marker.index) ?? 0;
          coincidentMarkers.set(marker.index, collision + 1);
          indicator.style.left = targetPosition.left + targetPosition.width / 2 - arrayPosition.left + "px";
          indicator.style.top = (isStackTrace
            ? targetPosition.top - arrayPosition.top - 14
            : rowPosition.top - arrayPosition.top - 25) - collision * 14 + "px";
        });
        const moves = nextNodes
          .filter(({ key, isNew }) => !isNew && previousPositions.has(key))
          .map(({ key, node }) => {
            const previous = previousPositions.get(key);
            const currentPosition = node.getBoundingClientRect();
            return {
              node,
              x: isStackTrace ? 0 : previous.left - currentPosition.left,
              y: previous.top - currentPosition.top,
            };
          })
          .filter(({ x, y }) => Math.abs(x) > 1 || Math.abs(y) > 1);
        moves.forEach(({ node, x, y }) => {
          node.classList.add("moving");
          node.style.transition = "none";
          node.style.transform = "translate3d(" + x + "px, " + y + "px, 0)";
        });
        if (moves.length) {
          row.offsetWidth;
          requestAnimationFrame(() => {
            moves.forEach(({ node }) => {
              node.style.transition = "";
              node.style.transform = "";
              node.addEventListener("transitionend", () => node.classList.remove("moving"), { once: true });
            });
          });
        }
        }

        traceList.replaceChildren();
        traceLabels.forEach(([label, detail], index) => {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "trace-item" + (index < current ? " done" : "");
          if (index === current) button.setAttribute("aria-current", "step");
          button.innerHTML = '<span class="trace-icon">' + (index < current ? "✓" : index + 1) + '</span><span><span class="trace-label"></span><span class="trace-detail"></span></span>';
          button.querySelector(".trace-label").textContent = label;
          button.querySelector(".trace-detail").textContent = detail;
          button.addEventListener("click", () => { pause(); current = index; render(); });
          item.append(button);
          traceList.append(item);
        });

        document.getElementById("step-count").textContent = "Step " + (current + 1) + " of " + frames.length;
        document.getElementById("progress-label").textContent = (current + 1) + " / " + frames.length;
        progress.value = current;
        progress.max = Math.max(0, frames.length - 1);
        const variables = document.getElementById("variables");
        variables.replaceChildren();
        const variableValues = frame.variables ?? { i: frame.i ?? "—", j: frame.j ?? "—", swapped: frame.swapped };
        Object.entries(variableValues).forEach(([name, value]) => {
          const entry = document.createElement("div");
          entry.className = "variable-row";
          const key = document.createElement("span");
          key.className = "variable-name";
          key.textContent = name;
          const content = document.createElement("span");
          content.className = "variable-value";
          content.textContent = String(value);
          entry.append(key, content);
          variables.append(entry);
        });
        document.getElementById("explanation-title").textContent = frame.title;
        document.getElementById("explanation-text").textContent = isLinkedListTrace
          ? "Showing the current values as " + linkedListSelect.selectedOptions[0].textContent +
            ". The arrows represent the selected list's node links."
          : frame.text;
        document.getElementById("array-title").textContent = isLinkedListTrace
          ? frame.values.length
            ? linkedListSelect.selectedOptions[0].textContent + " · head: " + frame.values[0]
            : linkedListSelect.selectedOptions[0].textContent + " · empty"
          : isTreeTrace
            ? treeModel.label + " · " + treeTraversalSelect.selectedOptions[0].textContent
          : isStackTrace
          ? frame.values.length ? "C++ std::stack · top: " + frame.values[0] : "C++ std::stack · empty"
          : isQueueTrace && isDebugTrace
            ? frame.values.length
              ? "C++ std::queue · front: " + frame.values[0]
              : "C++ std::queue · empty"
            : isDebugTrace
              ? "Live debugger snapshot · " + (frame.sourceName ?? "paused")
              : frame.arrayTitle ?? "Binary search";
        if (Array.isArray(frame.complexity)) {
          document.querySelectorAll(".complexity-row code").forEach((item, index) => {
            item.textContent = frame.complexity[index] ?? "";
          });
        }
        const structureLabel = isLinkedListTrace
          ? linkedListSelect.selectedOptions[0].textContent
          : isTreeTrace ? treeModel.label
          : isStackTrace ? "Stack" : isQueueTrace ? "Queue" : "Array";
        document.querySelector(".view-caption").textContent = isDebugTrace
          ? structureLabel + " · " + frame.variableName + " · " + frame.values.length + " items"
          : structureLabel + " · " + frame.values.length + (isTreeTrace ? " nodes" : " items");
        document.querySelector(".breadcrumb strong").textContent = isLinkedListTrace
          ? linkedListSelect.selectedOptions[0].textContent
          : isTreeTrace
            ? treeTraversalSelect.selectedOptions[0].textContent + " traversal"
          : isStackTrace
          ? "C++ Stack"
          : isQueueTrace
            ? isDebugTrace ? frame.variableName : "Queue"
            : isDebugTrace ? frame.variableName : "Binary search";
        document.getElementById("visualization-canvas").setAttribute(
          "aria-label",
          isLinkedListTrace
            ? linkedListSelect.selectedOptions[0].textContent + " visualization"
            : isTreeTrace ? treeModel.label + " " + treeTraversalSelect.value + " visualization"
            : isStackTrace ? "Stack visualization" : isQueueTrace ? "Queue visualization" : "Array visualization",
        );
        document.querySelector(".explanation-icon").textContent =
          isTreeTrace ? "⌄" : isLinkedListTrace ? "→" : isStackTrace || isQueueTrace ? "↓" : "↔";
        const iterationMarkers = ["i", "j", "k"].map((name) => ({
          name,
          index: Number.isInteger(frame[name]) ? frame[name] : undefined,
        }));
        const hasIterationMarkers = iterationMarkers.some((marker) => marker.index !== undefined);
        const legend = isTreeTrace
          ? ["Current node", "Visited node", "Unvisited node"]
          : isLinkedListTrace
          ? linkedListSelect.value === "circular-doubly"
            ? ["Head ↔ first node", "Previous and next pointers", "Tail ↔ head"]
            : linkedListSelect.value === "circular-singly"
              ? ["Head → first node", "Next pointer", "Tail → head"]
              : linkedListSelect.value === "doubly"
                ? ["Head ↔ first node", "Previous and next pointers", "Tail ↔ null"]
                : ["Head → first node", "Next pointer", "Tail → null"]
          : isQueueTrace
          ? [
            "Front" + (frame.values.length ? " · index 0" : ""),
            "Waiting items",
            "Rear" + (frame.values.length ? " · index " + (frame.values.length - 1) : ""),
          ]
          : isStackTrace
            ? [
              "Top" + (frame.values.length ? " · index 0" : ""),
              "Stack items",
              "Bottom" + (frame.values.length ? " · index " + (frame.values.length - 1) : ""),
            ]
            : hasIterationMarkers
              ? iterationMarkers.map((marker) => marker.index === undefined
                ? marker.name
                : marker.name + " · index " + marker.index)
            : ["Low bound", "Middle value", "High bound"];
        document.querySelectorAll(".legend-item").forEach((item, index) => {
          item.querySelector(".legend-text").textContent = legend[index];
        });
        document.getElementById("restart").disabled = false;
        document.getElementById("previous").disabled = current === 0;
        playButton.disabled = false;
        document.getElementById("next").disabled = isDebugTrace ? isPlaying : current === frames.length - 1;
      }

      function renderTree(frame) {
        const svgNamespace = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNamespace, "svg");
        const positions = new Map();
        const leaves = new Map();
        const width = 760;
        const radius = 22;
        let maxDepth = 0;
        function treeChildren(node) {
          return node.children.filter(Boolean);
        }
        function countLeaves(node) {
          maxDepth = Math.max(maxDepth, node.depth ?? 0);
          const children = treeChildren(node);
          if (!children.length) {
            leaves.set(node.id, 1);
            return 1;
          }
          const count = children.reduce((sum, child) => sum + countLeaves(child), 0);
          leaves.set(node.id, count);
          return count;
        }
        function place(node, left, right, depth) {
          node.depth = depth;
          maxDepth = Math.max(maxDepth, depth);
          const x = (left + right) / 2;
          const y = 44 + depth * 82;
          positions.set(node.id, { x, y });
          const children = treeChildren(node);
          if (children.length === 1) {
            const child = children[0];
            const childRange = node.children.indexOf(child) === 0 ? [left, x] : [x, right];
            place(child, childRange[0], childRange[1], depth + 1);
            return;
          }
          let cursor = left;
          const totalLeaves = leaves.get(node.id);
          children.forEach((child) => {
            const childRight = cursor + (right - left) * leaves.get(child.id) / totalLeaves;
            place(child, cursor, childRight, depth + 1);
            cursor = childRight;
          });
        }
        countLeaves(treeModel.root);
        place(treeModel.root, 32, width - 32, 0);
        svg.setAttribute("class", "tree-svg");
        svg.setAttribute("viewBox", "0 0 " + width + " " + (maxDepth * 82 + 90));
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", treeModel.label + " tree");

        treeModel.nodes.forEach((node) => {
          const parentPosition = positions.get(node.id);
          treeChildren(node).forEach((child) => {
            const childPosition = positions.get(child.id);
            const edge = document.createElementNS(svgNamespace, "line");
            edge.setAttribute("class", "tree-edge");
            edge.setAttribute("x1", parentPosition.x);
            edge.setAttribute("y1", parentPosition.y + radius);
            edge.setAttribute("x2", childPosition.x);
            edge.setAttribute("y2", childPosition.y - radius);
            svg.append(edge);
          });
        });
        treeModel.nodes.forEach((node) => {
          const position = positions.get(node.id);
          const group = document.createElementNS(svgNamespace, "g");
          group.dataset.nodeId = node.id;
          group.setAttribute(
            "class",
            "tree-node" + (frame.activeNode === node.id
              ? " current"
              : frame.visited.includes(node.id) ? " visited" : ""),
          );
          group.setAttribute("transform", "translate(" + position.x + " " + position.y + ")");
          const circle = document.createElementNS(svgNamespace, "circle");
          circle.setAttribute("r", radius);
          const text = document.createElementNS(svgNamespace, "text");
          text.textContent = String(node.value);
          group.append(circle, text);
          svg.append(group);
        });
        treeView.replaceChildren(svg);
        const activeNode = svg.querySelector('[data-node-id="' + frame.activeNode + '"]');
        if (activeNode) {
          const nodePosition = activeNode.getBoundingClientRect();
          const viewPosition = treeView.parentElement.getBoundingClientRect();
          if (!treeSelectionInitialized) {
            treeSelection.style.transition = "none";
          }
          treeSelection.style.left = nodePosition.left + nodePosition.width / 2 - viewPosition.left + "px";
          treeSelection.style.top = nodePosition.top + nodePosition.height / 2 - viewPosition.top + "px";
          treeSelection.hidden = false;
          if (!treeSelectionInitialized) {
            treeSelectionInitialized = true;
            requestAnimationFrame(() => { treeSelection.style.transition = ""; });
          }
        }
      }

      function createTreeNode(value, id) {
        return { value, id, children: [] };
      }

      function makeLevelTree(values, arity) {
        const nodes = values.map((value, index) => createTreeNode(value, "node-" + index));
        nodes.forEach((node, index) => {
          const firstChild = index * arity + 1;
          node.children = nodes.slice(firstChild, firstChild + arity);
        });
        return { root: nodes[0], nodes };
      }

      function makeBinarySearchTree(values) {
        const nodes = [];
        let root = null;
        values.forEach((value, index) => {
          const node = createTreeNode(value, "node-" + index);
          nodes.push(node);
          if (!root) {
            root = node;
            return;
          }
          let parent = root;
          while (true) {
            const side = value < parent.value ? 0 : 1;
            if (!parent.children[side]) {
              parent.children[side] = node;

              break;
            }
            parent = parent.children[side];
          }
        });
        return { root, nodes };
      }

      function makeTree(mode) {
        switch (mode) {
          case "full":
            return { ...makeLevelTree([8, 4, 12, 2, 6, 10, 14], 2), label: "Full binary tree" };
          case "complete":
            return { ...makeLevelTree([8, 4, 12, 2, 6, 10, 14, 1, 3], 2), label: "Complete binary tree" };
          case "binary":
            return { ...makeLevelTree([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 2), label: "2-ary tree" };
          case "ternary":
            return { ...makeLevelTree([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 3), label: "3-ary tree" };
          default:
            return {
              ...makeBinarySearchTree([8, 4, 12, 2, 6, 10, 14]),
              label: "Binary search tree",
            };
        }
      }

      function treeTraversal(node, order, result) {
        const children = node.children.filter(Boolean);
        if (order === "preorder") result.push(node);
        if (order === "inorder") {
          const firstChild = node.children[0];
          if (firstChild) treeTraversal(firstChild, order, result);
          result.push(node);
          children.filter((child) => child !== firstChild)
            .forEach((child) => treeTraversal(child, order, result));
          return;
        }
        children.forEach((child) => treeTraversal(child, order, result));
        if (order === "postorder") result.push(node);
      }

      function activateTreeDemo() {
        pause();
        isDebugTrace = false;
        isStackTrace = false;
        isQueueTrace = false;
        isLinkedListTrace = false;
        isTreeTrace = true;
        row.className = "array-row";
        linkedListSelect.hidden = true;
        treeSelect.hidden = false;
        treeTraversalSelect.hidden = false;
        treeModel = makeTree(treeSelect.value);
        const order = treeTraversalSelect.value;
        const traversal = [];
        treeTraversal(treeModel.root, order, traversal);
        frames = traversal.map((node, index) => ({
          values: treeModel.nodes.map((item) => item.value),
          activeNode: node.id,
          visited: traversal.slice(0, index).map((item) => item.id),
          title: "Visit " + node.value,
          text: order === "inorder" && treeModel.nodes.some((item) => item.children.length > 2)
            ? "In a 3-ary tree, in-order visits the first child, the node, then the remaining children from left to right."
            : "The " + order.replace("order", "-order") + " traversal visits node " + node.value + ".",
          variables: {
            tree: treeModel.label,
            traversal: treeTraversalSelect.selectedOptions[0].textContent,
            currentNode: node.value,
            visited: index + 1 + " / " + traversal.length,
          },
        }));
        traceLabels = frames.map((frame, index) => [
          "Visit " + traversal[index].value,
          (index + 1) + " of " + traversal.length + " nodes",
        ]);
        current = 0;
        document.querySelector(".app").classList.remove("no-debug");
        render();
        status.textContent = "Ready to play";
      }

      function pause() {
        if (timer !== null) {
          window.clearTimeout(timer);
          window.clearInterval(timer);
        }
        timer = null;
        isPlaying = false;
        playButton.textContent = "▶";
        playButton.setAttribute("aria-label", "Play");
        status.textContent = "Paused";
      }

      function advance() {
        if (current >= frames.length - 1) {
          if (isTreeTrace) {
            current = 0;
            render();
            return;
          }
          pause();
          status.textContent = "Complete";
          return;
        }
        current += 1;
        render();
      }

      function requestDebugStep() {
        if (!isPlaying) return;
        status.textContent = "Stepping debugger";
        vscodeApi.postMessage({ type: "step" });
      }

      function play() {
        if (timer !== null) { pause(); return; }
        isPlaying = true;
        if (current === frames.length - 1) current = 0;
        playButton.textContent = "Ⅱ";
        playButton.setAttribute("aria-label", "Pause");
        render();
        if (isDebugTrace) {
          requestDebugStep();
        } else {
          status.textContent = "Playing";
          timer = window.setInterval(advance, Number(document.getElementById("speed").value));
        }
      }

      function stackOperation(previous, next) {
        if (!previous) return "Stack snap";
        if (next.length === previous.length + 1 &&
            JSON.stringify(next.slice(1)) === JSON.stringify(previous)) {
          return "Push " + next[0];
        }
        if (previous.length === next.length + 1 &&
            JSON.stringify(previous.slice(1)) === JSON.stringify(next)) {
          return "Pop " + previous[0];
        }
        return "Stack updated";
      }

      function queueOperation(previous, next) {
        if (!previous) return "Queue snap";
        if (next.length === previous.length + 1 &&
            JSON.stringify(next.slice(0, -1)) === JSON.stringify(previous)) {
          return "Enqueue " + next[next.length - 1];
        }
        if (previous.length === next.length + 1 &&
            JSON.stringify(previous.slice(1)) === JSON.stringify(next)) {
          return "Dequeue " + previous[0];
        }
        return "Queue updated";
      }

      function currentQueueMarkers(values) {
        if (values.length === 1) {
          return [{ index: 0, label: "F" }, { index: 0, label: "R" }];
        }
        return values.flatMap((_, index) => [
          ...(index === 0 ? [{ index, label: "F" }] : []),
          ...(index === values.length - 1 ? [{ index, label: "R" }] : []),
        ]);
      }

      function activateStructure(id) {
        const structure = latestStructures.get(id);
        const history = structureHistories.get(id);
        if (!structure || !history) return;
        selectedStructureId = id;
        isDebugTrace = true;
        isStackTrace = structure.kind === "stack";
        isQueueTrace = structure.kind === "queue";
        isTreeTrace = false;
        treeSelect.hidden = true;
        treeTraversalSelect.hidden = true;
        treeView.hidden = true;
        linkedListSelect.disabled = structure.kind !== "array";
        if (linkedListSelect.disabled) linkedListSelect.value = "array";
        linkedListSelect.hidden = structure.kind !== "array";
        isLinkedListTrace = !linkedListSelect.hidden && linkedListSelect.value !== "array";
        frames = history.frames;
        traceLabels = history.traceLabels;
        current = frames.length - 1;
        activeSourceLine = Number.isInteger(structure.line) ? structure.line : null;
        renderSource();
        render();
        const itemCount = structure.values.length + (structure.values.length === 1 ? " item" : " items");
        status.textContent = "Debugger paused · " + structure.variableName +
          " (" + itemCount + (isStackTrace ? " · stack" : isQueueTrace ? " · queue" : "") + ")";
      }

      function receiveStructures(snapshot) {
        latestStructures.clear();
        const presentIds = new Set();
        snapshot.structures.forEach((structure) => {
          const id = structure.kind + ":" + structure.variableName;
          presentIds.add(id);
          latestStructures.set(id, structure);
          let history = structureHistories.get(id);
          if (!history) {
            history = { frames: [], traceLabels: [] };
            structureHistories.set(id, history);
          }
          const previous = history.frames[history.frames.length - 1];
          const operation = structure.kind === "stack"
            ? stackOperation(previous?.values, structure.values)
            : structure.kind === "queue"
              ? queueOperation(previous?.values, structure.values)
              : "Array snapshot";
          const frame = {
            values: structure.values,
            markers: structure.kind === "queue" ? currentQueueMarkers(structure.values) : undefined,
            i: Number.isInteger(structure.variables?.i) ? structure.variables.i : null,
            j: Number.isInteger(structure.variables?.j) ? structure.variables.j : null,
            k: Number.isInteger(structure.variables?.k) ? structure.variables.k : null,
            title: structure.kind === "stack" || structure.kind === "queue" ? operation :
              "Paused at " + structure.sourceName + (structure.line ? ":" + structure.line : ""),
            text: structure.kind === "stack"
              ? structure.values.length
                ? "Live C++ stack snapshot. The top element is " + structure.values[0] + "."
                : "Live C++ stack snapshot. The stack is empty."
              : structure.kind === "queue"
                ? structure.values.length
                  ? "Live C++ queue snapshot. Front: " + structure.values[0] +
                    "; rear: " + structure.values[structure.values.length - 1] + "."
                  : "Live C++ queue snapshot. The queue is empty."
              : "Live debugger values. Use the step controls to advance execution; the array updates each time it pauses.",
            swapped: false,
            done: [],
            variables: structure.variables ?? {},
            variableName: structure.variableName,
            sourceName: structure.sourceName,
            line: structure.line
          };
          if (!previous || JSON.stringify(previous.values) !== JSON.stringify(frame.values) ||
              previous.sourceName !== frame.sourceName || previous.line !== frame.line) {
            history.frames.push(frame);
            history.traceLabels.push([
              operation,
              structure.kind === "stack"
                ? structure.values.length
                  ? "Top → bottom: " + structure.values.join(", ")
                  : "Stack is empty"
                : structure.kind === "queue"
                  ? structure.values.length
                    ? "Front → rear: " + structure.values.join(", ")
                    : "Queue is empty"
                : structure.variableName + " = [" + structure.values.join(", ") + "]"
            ]);
            if (history.frames.length > 200) {
              history.frames.shift();
              history.traceLabels.shift();
            }
          }
        });

        for (const id of structureHistories.keys()) {
          if (!presentIds.has(id)) structureHistories.delete(id);
        }

        const firstId = presentIds.values().next().value;
        if (!presentIds.has(selectedStructureId)) selectedStructureId = firstId ?? null;

        structureSelect.replaceChildren();
        latestStructures.forEach((structure, id) => {
          const option = document.createElement("option");
          option.value = id;
          option.textContent = (structure.kind === "stack"
            ? "Stack · "
            : structure.kind === "queue" ? "Queue · " : "Array · ") +
            structure.variableName + " (" + structure.values.length + ")";
          structureSelect.append(option);
        });
        structureSelect.hidden = latestStructures.size < 2;
        if (selectedStructureId) {
          structureSelect.value = selectedStructureId;
          activateStructure(selectedStructureId);
        }
      }

      structureSelect.addEventListener("change", () => {
        pause();
        activateStructure(structureSelect.value);
      });
      linkedListSelect.addEventListener("change", () => {
        isLinkedListTrace = linkedListSelect.value !== "array";
        render();
      });
      treeDemoButton.addEventListener("click", activateTreeDemo);
      treeSelect.addEventListener("change", activateTreeDemo);
      treeTraversalSelect.addEventListener("change", activateTreeDemo);

      document.getElementById("previous").addEventListener("click", () => {
        pause();
        current = Math.max(0, current - 1);
        render();
      });
      document.getElementById("next").addEventListener("click", () => {
        if (isDebugTrace) {
          vscodeApi.postMessage({ type: "step" });
          status.textContent = "Stepping debugger";
        } else {
          pause();
          current = Math.min(frames.length - 1, current + 1);
          render();
        }
      });
      document.getElementById("restart").addEventListener("click", () => { pause(); current = 0; status.textContent = "Ready to play"; render(); });
      playButton.addEventListener("click", play);
      progress.addEventListener("input", () => { pause(); current = Number(progress.value); render(); });
      document.getElementById("speed").addEventListener("change", () => {
        if (timer !== null && !isDebugTrace) { pause(); play(); }
      });
      document.querySelectorAll(".view-tab").forEach((tab) => tab.addEventListener("click", () => {
        document.querySelectorAll(".view-tab").forEach((item) => item.classList.remove("active"));
        tab.classList.add("active");
        const showCode = tab.dataset.view === "code";
        document.getElementById("visualization-canvas").hidden = showCode;
        document.getElementById("visualization-legend").hidden = showCode;
        document.getElementById("code-canvas").hidden = !showCode;
      }));
      if (typeof acquireVsCodeApi === "function") {
        vscodeApi = acquireVsCodeApi();
        vscodeApi.postMessage({ type: "ready" });
        window.addEventListener("message", (event) => {
          if (event.data.type === "structuresSnapshot") {
            isDebugTrace = true;
            receiveStructures(event.data);
            if (isPlaying) {
              timer = window.setTimeout(requestDebugStep, Number(document.getElementById("speed").value));
            }
            return;
          }
          if (event.data.type === "debugStatus") {
            if (event.data.empty) {
              pause();
              structureHistories.clear();
              latestStructures.clear();
              selectedStructureId = null;
              frames = [];
              traceLabels = [];
              sourceCode = "";
              sourceStartLine = 1;
              activeSourceLine = null;
              isDebugTrace = false;
              isStackTrace = false;
              isQueueTrace = false;
              isLinkedListTrace = false;
              isTreeTrace = false;
              renderSource();
              renderEmpty(event.data.status);
            } else {
              status.textContent = event.data.status;
            }
            return;
          }
          if (event.data.type !== "source") return;
          sourceCode = event.data.code;
          sourceStartLine = event.data.startLine ?? 1;
          renderSource();
          const detection = event.data.detection;
          if (detection?.kind === "linked-list") {
            linkedListSelect.value = detection.variant ?? "singly";
            document.querySelector(".view-caption").textContent =
              event.data.language + " · " + (detection.variant === "doubly"
                ? "Doubly linked list"
                : "Singly linked list") + " detected";
          } else if (detection?.kind === "tree") {
            treeSelect.value = "bst";
            document.querySelector(".view-caption").textContent =
              event.data.language + " · Tree detected";
            activateTreeDemo();
          } else if (detection?.kind === "graph") {
            document.querySelector(".view-caption").textContent =
              event.data.language + " · Graph detected";
          } else {
            document.querySelector(".view-caption").textContent = event.data.language + " · source";
          }
          vscodeApi.setState({ code: event.data.code, language: event.data.language });
        });
      }
      renderSource();
      if (vscodeApi) {
        renderEmpty("No debugging detected");
      } else {
        sourceCode = [
          "list.insertAt(0, 10); // [10]",
          "list.insertAt(1, 30); // [10, 30]",
          "list.insertAt(1, 20); // [10, 20, 30]",
          "list.insertAt(0, 5);  // [5, 10, 20, 30]",
          "list.insertAt(4, 40); // [5, 10, 20, 30, 40]",
        ].join("\n");
        frames = [
          {
            values: [],
            sourceLine: 1,
            title: "Start with an empty list",
            text: "The list has no nodes yet.",
            arrayTitle: "Empty linked list",
            variables: { operation: "Initial state", head: "null" },
          },
          {
            values: [10],
            sourceLine: 1,
            title: "Insert 10 at the head",
            text: "The first node becomes both the head and the tail.",
            arrayTitle: "Insert 10 at head",
            variables: { operation: "insertAt(0, 10)", head: 10 },
          },
          {
            values: [10, 30],
            sourceLine: 2,
            title: "Insert 30 at the tail",
            text: "The new node is linked after the current tail.",
            arrayTitle: "Insert 30 at tail",
            variables: { operation: "insertAt(1, 30)", head: 10 },
          },
          {
            values: [10, 20, 30],
            sourceLine: 3,
            title: "Insert 20 in the middle",
            text: "The previous node now points to 20, which points to 30.",
            arrayTitle: "Insert 20 in middle",
            variables: { operation: "insertAt(1, 20)", head: 10 },
          },
          {
            values: [5, 10, 20, 30],
            sourceLine: 4,
            title: "Insert 5 at the head",
            text: "The new node becomes the head and points to the former first node.",
            arrayTitle: "Insert 5 at head",
            variables: { operation: "insertAt(0, 5)", head: 5 },
          },
          {
            values: [5, 10, 20, 30, 40],
            sourceLine: 5,
            title: "Insert 40 at the tail",
            text: "The tail points to the new node; its next pointer is null.",
            arrayTitle: "Insert 40 at tail",
            variables: { operation: "insertAt(4, 40)", head: 5 },
          },
        ];
        traceLabels = [
          ["Empty list", "No nodes are linked yet."],
          ["Insert 10 at head", "Create the first node."],
          ["Insert 30 at tail", "Append a node after 10."],
          ["Insert 20 in middle", "Link 10 → 20 → 30."],
          ["Insert 5 at head", "Update the head to 5."],
          ["Insert 40 at tail", "Append 40; its next pointer is null."],
        ];
        current = 0;
        linkedListSelect.value = "singly";
        linkedListSelect.hidden = false;
        isLinkedListTrace = true;
        status.textContent = "Preview";
        renderSource();
        render();
      }
